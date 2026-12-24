import { api } from "../lib/api";
import type { Category } from "../lib/types";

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

/** Most popular first, mixing areas. The rest follow: the first of every file, then the second of every file, and so on. */
const popular = [
  "netflix", "spotify", "chatgpt", "ica", "sl", "youtubepremium", "mcdonalds", "klarna", "swish", "claude",
  "maxburgers", "burgerking", "foodora", "ubereats", "boltfood", "wolt", "hm", "ikea", "zalando", "apple",
  "disneyplus", "hbomax", "viaplay", "tv4play", "icloud", "primevideo", "crunchyroll", "snapchatplus", "gemini",
  "tinder", "hinge", "uber", "bolt", "taxistockholm", "greensm", "cabonline", "lime", "voi", "coop", "willys",
  "lidl", "hemkop", "espressohouse", "waynescoffee", "pressbyran", "7eleven", "starbucks", "sats", "nordicwellness",
  "fitness24seven", "friskissvettis", "telia", "tele2", "telenor", "tre", "comviq", "hallon", "vimla", "halebop",
  "vattenfall", "eon", "tibber", "ellevio", "fortum", "if", "folksam", "trygghansa", "lansforsakringar", "hedvig",
  "vasttrafik", "skanetrafiken", "sj", "ul", "swedbank", "nordea", "seb", "handelsbanken", "csn", "revolut",
  "avanza", "nordnet", "sbab", "applemusic", "youtubemusic", "tidal", "skyshowtime", "appletv", "storytel",
  "bookbeat", "nextory", "podme", "audible", "playstationplus", "xboxgamepass", "nintendoswitchonline",
  "discordnitro", "twitch", "steam", "microsoft365", "googleone", "adobecreativecloud", "canva", "duolingo",
  "strava", "systembolaget", "apotea", "apotekhjartat", "vinted", "tradera", "shein", "temu", "amazon", "elgiganten",
  "webhallen", "sephora", "lyko", "kicks", "filmstaden", "ticketmaster", "airbnb", "sas", "ryanair", "hellofresh",
  "bahnhof", "dn", "aftonbladet", "svd", "expressen", "tiktok", "instagram", "bereal", "bumble", "badoo", "onlyfans",
  "patreon", "perplexity", "grok", "microsoftcopilot", "lovable", "cursor", "suno", "midjourney", "elevenlabs",
  "capcut", "picsart", "vsco", "notion", "teams", "outlook", "dropbox", "linkedin", "reddit", "telegram", "xpremium",
  "nordvpn", "expressvpn", "mullvad", "surfshark", "robloxpremium", "minecraftrealms", "fortnitecrew", "eafc",
  "callofduty", "counterstrike", "valorant", "leagueoflegends", "brawlstars", "clashroyale", "epicgames",
  "playstation", "xbox", "kfc", "subway", "dominos", "pizzahut", "pinchos", "sushiyama", "bastardburgers",
  "brodernas", "sibylla", "toogoodtogo", "thefork", "joeandthejuice", "redbull", "nocco", "celsius", "monsterenergy",
  "zyn", "velo", "snusbolaget", "hemmakvall", "mathem", "citygross", "linasmatkasse", "nike", "adidas", "zara",
  "asos", "ginatricot", "lindex", "weekday", "nakd", "nelly", "bershka", "uniqlo", "jdsports", "stadium", "sellpy",
  "plick", "boozt", "normal", "rituals", "bokadirekt", "cutters", "clasohlson", "jysk", "rusta", "jula", "biltema",
  "flyingtiger", "netonnet", "power", "inet", "kjell", "samsung", "legoinsiders", "easypark", "parkster", "circlek",
  "okq8", "preem", "korkortonline", "vr", "flixbus", "arlandaexpress", "norwegian", "ving", "tui", "bookingcom",
  "momondo", "postnord", "dhl", "instabox", "budbee", "paypal", "lunar", "wise", "lysa", "coinbase", "bankid", "stc",
  "actic", "gymshark", "lifesum", "myfitnesspal", "flo", "1177", "kry", "mindler", "folktandvarden", "synsam",
  "specsavers", "headspace", "calm", "github", "shopify", "vercel", "udemy", "quizlet", "kahoot",
  "studentlitteratur", "akademibokhandeln", "adlibris", "bokus", "studentkortet", "mecenat", "sssb", "hsb", "qasa",
  "blocket", "hemnet", "unionen", "kommunal", "akademikernasakassa", "agria", "lassie", "zooplus", "arken",
  "gronalund", "liseberg", "nordiskfilmbio", "svtplay", "soundcloud", "podimo", "discoveryplus", "f1tv",
  "svenskaspel", "atg", "porsche", "tesla", "volvocars", "popmart", "unicef", "cancerfonden", "airalo",
  "skatteverket",
];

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

/**
 * What a search word stands for: [searches, answers]. An answer is a company's name or id, or a word from the catalogue,
 * which means every company with that word. Answers come in this order; a company we do not have yet is skipped.
 */
export const guides: [searches: string, answers: string][] = [
  // Food and drink
  ["våffla,våfflor,waffle,waffles,crepes,pannkakor,pancakes,churros,donut,donuts,munk,munkar,cheesecake,smörgåstårta,brunch,milkbar,kaka,kakor,cookies", "Fluffy House,Espresso House,Wayne's Coffee,Pressbyrån,7-Eleven,kafé,bageri,konditori,matleverans"],
  ["bröd,bread,bageri,bakery", "Fabrique,Bröd & Salt,bageri,bröd,matbutik"],
  ["matcha,barista", "Espresso House,Wayne's Coffee,Starbucks,JOE & THE JUICE,matcha,kafé"],
  ["slush,slushy,slushie", "Pressbyrån,7-Eleven,Circle K"],
  ["froyo,frozen yogurt,frozen yoghurt,yoghurtglass", "Yogiboost,glass"],
  ["milkshake,milkshakes", "McDonald's,MAX Burgers,Burger King,Milkshake"],
  ["bubbeltea,bubbelte,boba,bubble tea", "bubble tea,boba"],
  ["kinesisk", "kinamat,WeChat,RedNote"],
  ["kinamat,chinese food", "ChopChop Asian Express,PONG,Rosegarden,matleverans,kinamat"],
  ["pho,vietnamesisk mat,vietnamesiskt,vietnamese", "Eatnam,Saigon Food,matleverans,pho,asiatisk mat"],
  ["poke,poké,poke bowl,pokebowl", "Hawaii Poké,Oh Poké,Ohpoke,poke bowl"],
  ["açai,acai,acai bowl,açai bowl", "Naked Juicebar,JOE & THE JUICE"],
  ["smoothie,smoothies,juice", "smoothie,juicebar,matbutik"],
  ["kombucha", "kombucha,matbutik"],
  ["italiensk,italiensk mat", "Vapiano,Duolingo,Babbel,Busuu,italiensk mat"],
  ["french tacos,franska tacos", "tacos,matleverans"],
  ["soppa,soup", "Spoonery,sallad,matleverans"],
  ["pizza,pizzeria,pizzor", "pizzeria"],
  ["korean bbq,koreansk mat,all you can eat,buffé,buffe", "korean bbq,PONG,Rosegarden,koreansk mat,matleverans,asiatisk mat"],
  ["takeout,hämtmat,takeaway,take away", "matleverans,hämtmat"],
  ["maccen", "McDonald's"],
  ["mackan", "bensinstation"],
  ["bränsle,tanka,drivmedel", "bensinstation"],
  ["cigarett,cigaretter,cigarette,cigarettes,cigg,l&m,marlboro,rökning,tobak", "Marlboro,Pressbyrån,7-Eleven,ICA,Circle K,kiosk,tobak"],
  ["vattenpipa,shisha,hookah", "Pressbyrån,7-Eleven,kiosk,tobak"],
  ["vin,wine,rödvin,champagne", "Systembolaget,Vivino,Winefinder,vin"],
  ["whisky,whiskey,gin,vodka,rom,tequila", "Systembolaget,öl,sprit"],
  ["öl,beer", "Systembolaget,Shotluckan,BrewDog,Untappd,Mariestads,Norrlands Guld,Falcon,Carlsberg,Heineken,öl,sprit"],
  ["glutenfri,glutenfritt,gluten free,kosher", "matbutik,Belly Balance"],
  ["frukost,breakfast", "frukost,kafé"],
  ["jalla,jalla jalla", "Jalla Jalla,Ta'ameya,Mezefabriken,Tabbouli,matleverans"],
  ["falafel,falafelrulle,falafel bar", "Ta'ameya,Mezefabriken,Tabbouli,matleverans,kebab"],
  ["kebab,kebabrulle,kebabtallrik,shawarma,kebabpizza,arabisk mat,arabic food,middle eastern food", "Kebab Dudes,Kebabfabriken,German Doner Kebab,Holy Kebab,matleverans,Sevan,Ta'ameya,Mezefabriken,Tabbouli,kebab"],
  ["gyros,grekisk,grekiskt,grekisk mat,greek food,souvlaki", "Grekiska Grill & Bar,gyros,matleverans"],
  ["bao,dumpling,dumplings,dim sum,dimsum,kinesisk mat,kinesiskt", "ChopChop Asian Express,PONG,Beijing8,matleverans,dumplings,kinamat,asiatisk mat"],
  ["thaimat,thai food,thai", "Thai House Wok,Mae Thai Wok,matleverans,thai,thaimat"],
  ["ramen,nudlar,noodles,noodle house,noodle", "Ramen to Bíiru,Ai Ramen,matleverans,ramen,nudlar"],
  ["japansk mat,japanskt,japanese food,tokyo diner", "Sushi Yama,Kato Japansk Mat,Ramen to Bíiru,matleverans,sushi,ramen"],
  ["sushi,sushibar", "Sushi Yama,Itamae Sushi,Kikka Sushibar,Sticks'n'Sushi,Sumo Sushi,Yume Sushi,matleverans,sushi"],
  ["chicken,kyckling,wings", "KFC,Monster Chicken,Popeyes,Munchie Chicken,matleverans,kyckling,chicken"],
  ["taco,taco truck,el taco truck,mexikansk mat,mexikanskt,mexican food", "Taco Bar,Zócalo,La Neta,tacos,matleverans"],
  ["salad,sallad,sallader,saladbar,salladsbar,salladsbuffé", "Holy Greens,City Sallad,Picadeli,sallad,salad"],
  ["sandwich,smörgås,smörgåsar,macka,mackor", "Subway,Espresso House,Wayne's Coffee,JOE & THE JUICE,sandwich"],
  ["meatball,meatballs,köttbullar,husmanskost,swedish food", "IKEA,Scan,Felix,husmanskost,matleverans"],
  ["restaurang,restauranger,restaurant,restaurants,diner,bistro,brasserie,trattoria,la botte,tgi fridays", "TheFork,matleverans,restaurang"],
  ["glass,ice cream,glasskiosk,glassbar", "glass"],
  ["ägg,eggs,mjölk,milk,smör,frukt,fruit,grönsaker,vegetables,pitabröd,tortilla,bärkasse,vi-butikerna,favör", "ICA,Coop,Willys,Hemköp,Lidl,matbutik"],
  ["tofu", "ICA,Coop,Willys,Asian Market,matbutik"],
  ["skyr,kvarg", "Arla,Lindahls Kvarg,ICA,Coop,Willys,matbutik"],
  ["hälsans kök,vegofärs,veganskt,vegan food", "Hälsans Kök,Oumph!,Anamma,Quorn,ICA,Coop,Willys"],
  ["chark,charkuterier,pålägg,skinka", "Scan,ICA,Coop,Willys,MyParmesan,matbutik"],
  ["skolmat,skollunch,mellis", "ICA,Coop,Pressbyrån,7-Eleven,McDonald's,matbutik"],
  ["festis,cocio,oboy,saft", "ICA,Coop,Pressbyrån,7-Eleven,matbutik"],
  ["champis,sockerdricka,julmust,påskmust,apotekarnes", "ICA,Coop,Pressbyrån,7-Eleven,läsk"],
  ["powerking", "energidryck"],
  ["battery", "Batteriexperten,energidryck"],
  ["åbro,ölmärke", "Mariestads,Norrlands Guld,Falcon,öl"],
  ["chips,ostbågar", "OLW,Estrella,Doritos,Pringles,ICA,Coop,Pressbyrån"],
  ["godisbutik,godisgrossen,lösgodis,candy shop,sweets,sweets from heaven,4-gott,påskägg,påskgodis", "Hemmakväll,Candyking,Gottebiten,Candy World,Pressbyrån,ICA,godis"],
  ["catering", "Sabis,foodora,Wolt,ICA,catering"],
  ["hungrig,hungry,sugen på mat", "foodora,Uber Eats,Bolt Food,Wolt,McDonald's"],
  ["mat.se,matse", "Mathem,ICA,Coop,Willys,matbutik"],
  ["getir,gorillas", "foodora,Wolt,Uber Eats,Bolt Food,Mathem"],
  ["nära dej,lifvs,obemannad butik", "ICA ToGo,24SJU,ICA,Coop,Handlar'n,obemannad butik"],
  ["cystem,systemet", "Systembolaget"],
  ["palt,surströmming,renskav,spettekaka,äggakaka,tunnbröd,kroppkakor,raggmunk,blodpudding", "ICA,Coop,Willys,Hemköp,husmanskost"],
  ["halv special,hel special,korv med bröd,varmkorv,hot dog,tunnbrödsrulle,tunnbrödrulle", "Sibylla,Pressbyrån,7-Eleven,Circle K,ICA"],
  ["grillkorv,falukorv", "Scan,Sibylla,ICA,Coop,Willys"],
  ["pizzasallad", "Domino's,Pizza Hut,foodora,Uber Eats,pizzeria"],
  ["baksmälla,bakis,hangover", "McDonald's,foodora,Uber Eats,Apoteket,Apotea,Resorb"],
  ["borgir,smashed,smashie,smashed burger,carl's jr,carls junior,ghost burgers", "McDonald's,MAX Burgers,Burger King,Bastard Burgers,smash burger,matleverans"],
  ["late night food,nattöppet,nattmat,open late", "McDonald's,7-Eleven,Pressbyrån,foodora,Uber Eats,MAX Burgers,Bolt Food,Wolt"],
  ["julbord", "TheFork,ICA,Coop,Willys,Systembolaget,bordsbokning"],
  ["steak,steakhouse,stek,biff", "Texas Longhorn,Jensen's Bøfhus,Blackstone Steakhouse,TheFork,foodora,Uber Eats,Wolt"],
  ["indisk,indiskt,indisk mat,indisk restaurang,indian food,indian restaurant", "Indian Garden,Shanti,Dhaba Indian Street Food,Masala Kitchen,foodora,Uber Eats,Bolt Food,Wolt,indisk mat"],
  ["japansk", "Sushi Yama,Itamae Sushi,Ramen to Bíiru,Duolingo,Kato Japansk Mat,Kikka Sushibar,foodora"],
  ["koreansk", "foodora,Uber Eats,Wolt,Duolingo,korean bbq,koreansk mat,COSRX,YesStyle"],
  ["turkisk,turkiskt,turkisk mat,turkish food", "Kebab Dudes,Kebabfabriken,foodora,Uber Eats,Wolt,Trendyol,tabii,kebab"],
  ["libanesisk,libanesiskt,libanesisk mat,lebanese food", "Mezefabriken,Tabbouli,Ta'ameya,foodora,Uber Eats,Wolt"],
  ["persisk,persisk mat,persian food", "Tehran Grill,foodora,Uber Eats,Wolt"],
  ["thai express", "Thai House Wok,Mae Thai Wok,foodora,Uber Eats"],
  ["mitt möllan,food court,saluhall", "Malmö Saluhall,TheFork,foodora,Uber Eats"],
  ["katta kafé,kattcafé,kattkafé,cat cafe", "Espresso House,Wayne's Coffee,kafé"],
  // Everyday shopping
  ["husgeråd,köksgrejer", "IKEA,Clas Ohlson,Rusta,ÖoB,Normal,matbutik"],
  ["schampo,schampoo,shampoo,duschkräm", "Normal,Lyko,KICKS,Apotea,schampo,matbutik"],
  ["trisslott,triss,lott,lotter,skraplott", "Svenska Spel"],
  ["melatonin,allergitabletter,sovmask,receptfritt", "apotek"],
  ["aknebehandling,akne,acne", "CeraVe,La Roche-Posay,The Ordinary,acne,apotek"],
  ["mensen,mens,tampong,tampons,mensskydd,binda", "Flo,Clue,Libresse,Natural Cycles,mens,mensskydd,tampong,apotek"],
  ["condom,condoms,kondom,kondomer", "kondomer,RFSU,apotek"],
  ["diaper,diapers,blöja,blöjor", "blöjor,matbutik"],
  ["viagra,erektion,potens", "apotek,Doktor.se,Kry,Min Doktor"],
  ["hudläkare,dermatologist,eczema,eksem", "Doktor.se,Kry,Min Doktor,Capio,1177,hudklinik"],
  ["mole check,födelsemärke", "Doktor.se,Kry,1177,hudklinik"],
  ["ultraljud,ultrasound", "Mama Mia,vårdcentral"],
  ["abort,abortion", "1177,Mama Mia,RFSU"],
  ["håravfall,hair loss", "Nordic Hair Clinic,apotek"],
  ["hårvax,hair wax,hårspray", "Lyko,KICKS,hårvård"],
  ["vax,vaxning,waxing,nagelförlängning,fransförlängning", "Bokadirekt,Fresha,Treatwell,Veet,hårborttagning,skönhetssalong,naglar"],
  ["spa", "Hagabadet,Sturebadet,Yasuragi,Centralbadet,spa"],
  ["laser,laserbehandling", "hudklinik,hårborttagning"],
  ["linser,kontaktlinser,contact lenses", "Synsam,Specsavers,Lensway,Lenson,Lentiamo,Synoptik,kontaktlinser"],
  ["kemtvätt,dry cleaning,tvätteri,laundry", "Tvätta,kemtvätt,tvätteri,Avy,Boappa"],
  ["skräddare,tailor,skomakare,shoemaker,nyckelkopiering", "skräddare,skomakare,nyckelkopiering,Mister Minit"],
  ["overall,uthyrning kläder,clothes rental,hyra kläder", "hyra kläder,kostym,balklänning"],
  ["abaya,hijab,slöja,modest fashion", "abaya,hijab"],
  ["fast fashion,buy clothes,köpa kläder,plus size,maternity,gravidkläder,winter coat,vinterkappa,jultröja", "H&M,Lindex,Zalando,SHEIN,Zara,Bershka,klädbutik"],
  ["presentkort,gift card,gift cards", "GoGift,Apple,ICA,Ticketmaster,Zalando,H&M,presentkort"],
  ["vattenkokare,mikrovågsugn,microwave,dishwasher,diskmaskin,air conditioning,luftkonditionering,vitvaror,brödrost", "Elgiganten,POWER,NetOnNet,IKEA,Clas Ohlson,Electrolux,Whiteaway,vitvaror,airfryer"],
  ["water filter,vattenfilter,sensor", "Brita,Clas Ohlson,Elgiganten,Kjell & Company"],
  ["dator,datorer,computer,laptop", "Apple,Elgiganten,Webhallen,NetOnNet,Inet,Dell,Lenovo,dator"],
  ["gamingstol,gaming chair", "gamingstol,MaxGaming,Webhallen,IKEA,Elgiganten"],
  ["handkontroll,controller,gamepad", "PlayStation,Xbox,Nintendo,Webhallen,Elgiganten"],
  ["fjärrkontroll,skärmspegling,screen mirroring", "Google TV,Samsung,LG"],
  ["bilstereo,bilradio,car stereo", "bilstereo,Biltema,Jula,Kjell & Company"],
  ["mopeddelar,moped delar,mcdelar", "24MX,XLMOTO,Biltema"],
  ["moped,mopeder", "moped,mopedförsäkring"],
  ["kopiering,skriva ut,copy shop", "tryck,print"],
  ["photo printing,framkalla bilder", "CEWE,Önskefoto,Smartphoto,FreePrints,framkalla bilder"],
  ["stationery,papper,pennor", "Flying Tiger,Kontorsgiganten,Akademibokhandeln,Panduro"],
  ["manga shop,anime figurer,mangabutik,anime figures", "Science Fiction Bokhandeln,manga"],
  ["hantverkare,elektriker,electrician,plumber,rörmokare,låssmed,locksmith", "Offerta,Servicefinder,TaskRunner,hantverkare"],
  ["byggvaror,byggvaruhus,hardware store", "Byggmax,Bauhaus,Hornbach,K-Bygg,Beijer Byggmaterial,byggvaruhus"],
  ["lås,smart lås,lock", "Yale Home,AirKey,Nuki,Biltema"],
  ["hund,katt,dog,cat", "Arken Zoo,Zooplus,FirstVet,Agria Djurförsäkring,VetZoo,FoderBoxen,Bitiba,djuraffär"],
  ["vet,veterinär", "FirstVet,AniCura,Evidensia,veterinär"],
  ["lakan,sängkläder,påslakan,täcke,kudde,bedding", "IKEA,JYSK,Hemtex,Åhléns,Ellos"],
  ["vantar,handskar,mössa,halsduk,gloves", "H&M,Stadium,Lindex,XXL,KappAhl,Hestra"],
  ["overshirt", "Zara,H&M,Carhartt WIP,Weekday,ASOS,Zalando"],
  ["simkläder,badkläder,swimwear,bikini,baddräkt,badbyxor", "Lindex,KappAhl,H&M,Speedo,Stadium,swimwear"],
  ["simglasögon,swim goggles", "Stadium,Intersport,XXL,Speedo"],
  ["vattenflaska,vattenflaskor,water bottle,termos,termosmugg,stanley,stanley cup,stanley mugg", "Stanley,Owala,Hydro Flask,Chilly's,air up,waterdrop,Stadium,Naturkompaniet,Clas Ohlson"],
  ["hårtork,hårfön,hair dryer,plattång,locktång", "Dyson,ghd,BaByliss,Elgiganten,Lyko"],
  ["ansiktsmask,face mask,sheet mask", "KICKS,Lyko,Normal,The Ordinary,Sephora"],
  ["smink,makeup,make up store,face stockholm", "Sephora,Lyko,KICKS,Normal,smink"],
  ["p-stav,p-ring,minipiller,spiral", "Apotea,1177,p-piller,RFSU"],
  ["rökavvänjning,sluta röka,sluta snusa,nikotintuggummi,quit smoking", "Nicorette,Zonnic,Smoke Free,Apotea,quit smoking"],
  ["hyra frack,frack,hyra kostym", "Dressmann,MQ MARQET,Brothers,John Henric,kostym"],
  ["bal,balklänning,studentklänning,skolbal", "balklänning,kostym"],
  ["bröllopsklänning,brudklänning,wedding dress", "NA-KD,Nelly,Bubbleroom,Zalando,balklänning"],
  ["wedding,bröllop", "Guldfynd,Albrekts Guld,Interflora,Nelly,Dressmann,bröllop,wedding,balklänning"],
  ["bröllopsfotograf,photographer", "fotograf"],
  ["barber,barberare,barbershop,herrfrisör,frisör,klippa mig,balfrisyr,håruppsättning,perm,permanent", "Bokadirekt,Cutters,Fresha,Timma,Booksy,frisör,barber"],
  ["valentine,valentines day,valentin,alla hjärtans dag", "Interflora,Euroflorist,Flowerhouse,Pandora,Lindt"],
  ["blommor,flowers,blombud,blomsterbud,bukett", "Interflora,Euroflorist,Flowerhouse,Florister i Sverige,Plantagen,Blomsterlandet,blommor"],
  ["jul,julklapp,julklappar,christmas,xmas", "Flying Tiger Copenhagen,LEGO,Jula,Akademibokhandeln,Plantagen,Åhléns,julklapp"],
  ["adventskalender,julkalender,advent calendar,advent", "Lyko,KICKS,Sephora,LEGO,Rituals,adventskalender"],
  ["nyårsafton,nyår,new year", "Systembolaget,Partykungen,Rusta,restaurang"],
  ["party,fest,kalas,maskerad,maskeraddräkt,halloween,utklädning,partybutik", "Partykungen,Buttericks,Partyhallen,Maskeradspecialisten,maskerad"],
  ["hoppborg", "Leo's Lekland,JumpYard,Hygglo"],
  ["begagnade möbler,used furniture", "Blocket,Tradera,Myrorna,IKEA,Erikshjälpen"],
  ["emmaus,loppis,secondhandbutik", "Myrorna,Erikshjälpen,Tradera,second hand"],
  ["möbler,möbelbutik,furniture,confident living,venture home", "IKEA,Mio,JYSK,Trademax,Chilli,EM Home,möbler"],
  ["spegel,speglar,mirror", "IKEA,JYSK,Mio,Åhléns"],
  ["säng,sängar,madrass,mattress,emma madrass", "IKEA,JYSK,Emma,Mio,TEMPUR,Sova,Hästens,Trademax,madrass"],
  ["standing desk,höj och sänkbart skrivbord,höj- och sänkbart skrivbord,skrivbord,desk", "IKEA,JYSK,Kontorsgiganten,Trademax,Autonomous"],
  ["office chair,ergonomisk stol,kontorsstol,skrivbordsstol", "IKEA,JYSK,Kontorsgiganten,Trademax,Herman Miller,Autonomous,DXRacer"],
  ["garderob,wardrobe", "IKEA,JYSK,Elfa,Marbodal,Kvik,Ballingslöv"],
  ["led,ledljus,ledlampa,led light,led strip", "Philips Hue,Govee,IKEA,Clas Ohlson,Twinkly,belysning"],
  ["elektronik,electronics,hemelektronik,phonehouse,the phone house", "Elgiganten,NetOnNet,Webhallen,POWER,Kjell & Company,Inet,elektronik"],
  ["chromebook", "Elgiganten,NetOnNet,Webhallen,Acer,Lenovo,HP,Google Chrome"],
  ["projektor,projector", "Epson,Samsung,Elgiganten,NetOnNet"],
  ["robot,robotgräsklippare", "Roborock,iRobot Roomba,Dreame,Husqvarna,Elgiganten"],
  ["skrivare,printer", "HP,Epson,Canon,inkClub,Elgiganten"],
  ["bläck,bläckpatron,toner,printer ink", "inkClub,HP,Epson,Canon"],
  ["kabel,kablar,cable,laddkabel,usb-kabel", "Kjell & Company,Clas Ohlson,Teknikdelar,Elgiganten"],
  ["hårddisk,hard drive,ssd,minneskort,sd card,sd-kort,memory card,usb-minne", "SanDisk,Samsung,Lexar,Synology,Elgiganten,Webhallen,Kjell & Company,CyberPhoto"],
  ["nas", "Synology,UGREEN"],
  ["tejp,postpåsar,fraktpåsar,paketetiketter,bubbelplast,mailers,emballage,packaging,kartonger", "Packhelp,Rajapack,noissue,Boxon,Clas Ohlson,PostNord"],
  ["konstmaterial,art supplies,pysselbutik,scrapbooking,scrapbook,akvarell,vattenfärg,hobbybutik,hobbyisten,litorina", "Panduro,Søstrene Grene,Kreatima,Cricut,pyssel"],
  ["barnvagn,barnvagnar,stroller", "Jollyroom,Babyland,barnvagn"],
  ["leksaker,leksaksbutik,toys,toy shop,toys r us,br leksaker,barnens hus", "LEGO,Lekia,Lekmer,Jollyroom,leksaker"],
  ["hunddagis,hundvakt,hundpassning,dog walker,dog sitter", "Rover,Pawshake,Gudog,hunddagis"],
  ["hamster,kanin,marsvin,akvarium,fish tank,dogman", "Arken Zoo,zooplus,Granngården,djuraffär"],
  ["skateshop,skate shop,skejt,skejtbutik,sk8,boardshop,longboard,skateboard,skejtpark,skatepark", "Junkyard,Blue Tomato,Vans,skatedeluxe,SkatePro,skateboard"],
  ["sneaker resale,sneakers resale", "GOAT,StockX,Sneakersnstuff,Vinted"],
  ["workout clothes,gym clothes,fitness clothes,träningskläder", "Gymshark,Nike,Stadium,träningskläder"],
  ["nutrition", "Lifesum,MyFitnessPal,Gymgrossisten,Tillskottsbolaget,kosttillskott"],
  ["skolböcker,schoolbooks,kurslitteratur,kursbokhandeln", "Studentlitteratur,Akademibokhandeln,Adlibris,Bokus,Campusbokhandeln,kurslitteratur"],
  ["comixology,digital comics", "Amazon Kindle,GlobalComix,DC Universe Infinite,Comics Heaven"],
  ["köpcentrum,galleria,köpcenter,shopping centre,mall,c4 shopping,kista galleria,gallerian,nacka forum,farsta,farsta centrum,krämaren,entré malmö", "Westfield,köpcentrum,galleria,shopping center"],
  ["täby centrum,mall of scandinavia", "Westfield"],
  ["maria black,smycken,jewellery", "Maria Black,Pandora,Edblad,Guldfynd,smycken"],
  ["mattor,matta,rugs", "RugVista,Jotex,IKEA,JYSK,Nordic Knots,Trademax,Ellos"],
  ["tvättmedel,diskmedel,toalettpapper,toilet paper,toapapper,detergent,laundry detergent,hygien,hushållspapper,städgrejer", "ICA,Coop,Willys,Normal,matbutik,ÖoB,Rusta"],
  ["kaffebryggare,coffee maker", "Moccamaster,Elgiganten,NetOnNet,DeLonghi,Wilfa,Aarke,IKEA"],
  ["air fryer,airfryer", "Elgiganten,POWER,NetOnNet,Ninja,Philips,IKEA,Clas Ohlson,Electrolux,airfryer"],
  ["vacuum,dammsugare,robotdammsugare,robot vacuum,dreamehome", "Dyson,Roborock,Elgiganten,Electrolux,iRobot Roomba,Shark,Xiaomi,NetOnNet"],
  ["tablet,surfplatta,läsplatta", "Apple,Samsung,Elgiganten,NetOnNet,Webhallen,Lenovo"],
  ["mus,datormus,mouse,gaming mus", "Logitech,Razer,Webhallen,Elgiganten,Inet,SteelSeries,MaxGaming"],
  ["keyboard", "Logitech,Razer,Keychron,Webhallen,Yamaha,Korg,Simply Piano"],
  ["tangentbord", "Logitech,Razer,Keychron,Webhallen,Elgiganten,Inet,SteelSeries,Facemoji Keyboard,tangentbord"],
  ["ps5,ps4,playstation 5", "PlayStation Plus,PlayStation Store,Webhallen,Elgiganten,NetOnNet"],
  ["switch 2,nintendo switch 2,switch", "Nintendo Store,Nintendo Switch Online,Webhallen,Elgiganten,NetOnNet"],
  ["playstation network", "PlayStation Plus,PlayStation Store"],
  ["konsolspel,console games", "PlayStation Plus,Xbox Game Pass,Nintendo Switch Online,PlayStation Store,Xbox,Webhallen"],
  ["capture card,greenscreen,green screen", "Elgato,AVerMedia,Kjell & Company,Webhallen,Inet"],
  ["mikrofonarm,mic arm", "RØDE,Elgato,Thomann,Kjell & Company"],
  ["phone house,elgiganten phone house", "Elgiganten"],
  ["skaffa mobil,ny mobil,köpa mobil,buy a phone", "Apple,Samsung,Elgiganten,Telia,Tele2,Telenor,Tre"],
  ["cap,caps,keps,beanie", "Hatstore,Nike,Junkyard,Stadium,JD Sports"],
  ["bra,bh,behå,stringtrosor,trosor", "Lindex,KappAhl,Hunkemöller,H&M,Gina Tricot,underkläder"],
  ["wig,peruk,peruker,wigs", "Buttericks,Partykungen,Rapunzel of Sweden,Partyhallen"],
  ["hårförlängning,hair extensions,löshår", "Rapunzel of Sweden,Bokadirekt,Lyko,Buttericks"],
  ["hair dye,hårfärg,hårfärgning", "Lyko,KICKS,Normal,Apotea,Garnier,Wella,Schwarzkopf"],
  ["torrschampo,dry shampoo,hårschampo", "Lyko,KICKS,Normal,Apotea,matbutik"],
  ["curling iron,hair straightener", "ghd,BaByliss,Dyson,Elgiganten,Lyko"],
  ["cerat,läppbalsam,lip balm,handcream,hand cream,handkräm", "Normal,Apotea,KICKS,Lyko,Apoteket"],
  ["skäggolja,beard oil", "Lyko,Apotea,Apoteket,Normal"],
  ["fotvård,insoles,sulor,skosulor,stödstrumpor", "Apotea,Apoteket,Stadium,Apotek Hjärtat,Mister Minit"],
  ["sugaring", "Bokadirekt,Treatwell,Fresha,hårborttagning"],
  ["brynlaminering,browlift,lashlift,brow lamination,ögonbryn", "Bokadirekt,Fresha,Rapide Brow & Lash Bar,Timma,Treatwell"],
  ["sömntabletter,sleeping pills,sömnmedel", "Apoteket,Apotea,Kry,Apotek Hjärtat,1177"],
  ["ögondroppar,eye drops,covid test,covidtest", "Apotea,Apoteket,Apotek Hjärtat,Kronans Apotek"],
  ["elvanse,concerta,ritalin,medikinet,recept medicin", "Apoteket,Apotek Hjärtat,Kronans Apotek,Apotea"],
  ["pregnancy test,graviditetstest", "Clearblue,Apotea,Apoteket,Apotek Hjärtat,Normal"],
  ["kontaktlinsvätska,linsvätska", "Lensway,Lenson,Specsavers,Synsam,Apotea"],
  ["tandborste,toothbrush,tandkräm,toothpaste", "Apotea,Normal,Apoteket,Oral-B,tandborste,tandkräm"],
  ["synintyg,synundersökning,eye test", "Synsam,Specsavers,Synoptik,Smarteyes"],
  ["retainer,bettskena,mouthguard,wisdom tooth,visdomstand,tandvärk", "Folktandvården,Praktikertjänst,Aqua Dental,tandläkare"],
  ["nose job,näsoperation,näsplastik", "Akademikliniken,Nordiska Kliniken"],
  ["panikångest,ångest,panic attack", "Mindler,Kry,1177,Mind,psykolog"],
  ["kvinnojour,naloxon,bvc,barnavårdscentral", "1177,Kry,vårdcentral"],
  ["suicide hotline,suicide,självmord,self harm,självskada,självskadebeteende", "Mind,Suicide Zero,Bris,1177"],
  ["blodgivning,ge blod,blood donation", "Blodcentralen,GeBlod,1177"],
  ["bestick,lunchbox,lunchlåda,matlåda,cutlery", "IKEA,Clas Ohlson,Åhléns,JYSK,Rusta"],
  ["bälte,belt,paraply,umbrella,purse,plånbok,wallet", "H&M,Åhléns,Lindex,Zalando,Clas Ohlson"],
  ["kastrull,stekpanna,frying pan,saucepan", "IKEA,Tefal,Cervera,Clas Ohlson,Åhléns"],
  ["bokhylla,bookshelf", "IKEA,String Furniture,JYSK,Mio"],
  ["candles,stearinljus,doftljus,scented candle", "IKEA,Rituals,Granit,Diptyque,Åhléns"],
  ["mysbyxor,mjukisbyxor,sweatpants,joggers", "H&M,Gina Tricot,Lindex,Weekday,Nike,Zalando"],
  ["heels,klackskor,klackar,högklackat", "Zalando,Nelly,DinSko,Steve Madden"],
  ["slippers,tofflor,raincoat,regnjacka,regnkläder", "Zalando,H&M,Stadium,UGG,Rains"],
  ["rollerblades,inlines,rullskridskor", "SkatePro,Stadium,XXL,Intersport"],
  ["träningsband,hantlar,dumbbells,yogamatta,yoga mat", "Stadium,XXL,Intersport,Eleiko,Casall"],
  ["träningsskor,running shoes,löparskor,gympaskor", "ASICS,HOKA,On,Nike,adidas,Stadium,New Balance,löparskor"],
  ["jersey,football shirt,football jersey,fotbollströja,matchtröja", "Unisport,Nike,adidas,Stadium,Intersport"],
  ["basketball,basketboll,basket", "Nike,Stadium,Foot Locker,NBA League Pass,NBA 2K27"],
  ["innebandyklubba,innebandy", "Stadium,Intersport,XXL,Salming"],
  ["sportaffär,sportbutik,sport shop,sports store", "Stadium,Intersport,XXL,Team Sportia"],
  ["skolväska,school bag,ryggsäck,backpack", "Fjällräven,Eastpak,Stadium,Åhléns,Naturkompaniet"],
  ["tent,tält,sovsäck,sleeping bag,liggunderlag", "Outnorth,Naturkompaniet,XXL,Stadium,Fjällräven,Haglöfs,Intersport,friluft,camping"],
  ["cykellås,cykelbelysning,cykellampa,cykelhjälm,bike lock,bike light", "Biltema,Clas Ohlson,Sportson,Cykloteket,XXL"],
  ["hundfoder,kattfoder,hundmat,kattmat,dog food,cat food", "Arken Zoo,Zooplus,VetZoo,Granngården,FoderBoxen,Bitiba,Hill's Pet Nutrition,Doggy"],
  ["kattvakt", "Rover,Pawshake"],
  ["vinylskivor,vinyl records,lp-skivor", "Ginza,Bengans,Discogs"],
  ["drums,trummor,trumset", "Thomann,Yamaha,DLX Music,Musikbörsen,Musora"],
  ["akrylfärg,oljefärg,acrylic paint,ceramics,lera", "Panduro,Kreatima,Slöjd-Detaljer"],
  ["sewing,sy,symaskin,sewing machine,tyg", "Selfmade (Stoff & Stil),Ohlssons Tyger,Panduro,IKEA,Elgiganten"],
  ["plants,krukväxter,houseplants", "Plantagen,IKEA,Blomsterlandet,Planta"],
  ["christmas tree,julgran,julgransbelysning", "Plantagen,IKEA,Bauhaus,Blomsterlandet,Rusta"],
  ["secret santa,tomte,hemliga tomten", "Flying Tiger Copenhagen,Normal,CoolStuff,Åhléns,Partykungen"],
  ["påsk,easter", "ICA,Coop,Willys,Flying Tiger Copenhagen,Hemmakväll"],
  ["black friday,black week,cyber monday,mellandagsrea", "Prisjakt,PriceRunner,Elgiganten,NetOnNet,Zalando"],
  ["mors dag,mother's day", "Interflora,Euroflorist,Rituals,Pandora,Flowerhouse"],
  ["fars dag,father's day", "Dressmann,Systembolaget,Clas Ohlson,CoolStuff"],
  ["antikviteter,antiques,auktion", "Tradera,Auctionet,Bukowskis,Blocket"],
  ["fotoautomat,passfoto,id-foto,passport photo", "Fotoquick,Körkortsfoto.com,Polisen"],
  ["retrospelsbutiken", "Retrospelbutiken"],
  ["bok,böcker,books", "Akademibokhandeln,Adlibris,Bokus,Storytel,Amazon Kindle,BookBeat,Nextory,böcker"],
  ["ebook,ebooks,e-bok,e-böcker", "Storytel,BookBeat,Nextory,Amazon Kindle,Kobo Plus,e-bok"],
  ["studentbokhandel,college books", "Campusbokhandeln,Studentlitteratur,Akademibokhandeln,Adlibris,Bokus"],
  ["lan,lan party", "DreamHack,Swedbank,Nordea,Lendo,Zmarta"],
  ["fiskars", "Clas Ohlson,IKEA,Bauhaus,Jula"],
  ["tvätt", "Tvätta,Boka Tvätten,ICA,Coop,Willys,Elgiganten"],
  // Out and about
  ["jojo kort,jojo-kort,jojokort", "Skånetrafiken"],
  ["bil,bilar,car,cars", "Volvo Cars,Tesla,Porsche,Biltema,köpa bil,hyrbil,bilpool,verkstad,bil"],
  ["maps,map,karta,kartor,navigation,gps", "Google Maps,Waze,karta,gps"],
  ["google maps,google earth", "Google Maps,Google Earth,Google One"],
  ["ski,skidåkning,skiing", "SkiStar,Stadium,XXL,Idre Fjäll,Kläppen,skidor"],
  ["åre", "SkiStar"],
  ["boat,båt,sailing,segling", "Skippo,Navionics,boat,båt,båtförsäkring"],
  ["paintball,laserdome", "paintball,Prison Island,upplevelse"],
  ["ridskola,ridning,riding school", "häst,Hööks"],
  ["kulturskolan,kulturskola,fritidsgård", "kulturskola,kommun"],
  ["fyrverkerier,fireworks", "Rusta,ÖoB"],
  ["tatuering,tattoo,tatuerare", "Bokadirekt,tatuering"],
  ["martial arts,kampsport,boxning", "kampsport,gym"],
  ["övningskörning,övningsköra,kunskapsprov,uppkörning,körprov,teoriprov,körskola,trafikskola,taxi teori", "Trafikverket,Körkortonline.se,STR Körkortsboken,Ta Körkort,My Driving Academy,Mårtenssons Trafikskola,Teoricentralen,körkortsteori"],
  ["riskutbildning,introduktionsutbildning,riskettan,risk 1,risktvåan,risk 2,halkbana,halkan", "My Driving Academy,Mårtenssons Trafikskola,Trafikverket,riskettan,körkortsteori"],
  ["mopedkort,moppekort,am-kort,am kort", "Trafiko,Körkortonline.se,Ta Körkort,am-kort"],
  ["epa,epatraktor,a-traktor", "Biltema,Mopeddelar,OKQ8,Circle K,epatraktor,a-traktor"],
  ["snöskoter,skoter,snowmobile,lynx,ski-doo,skidoo", "Ski-Doo,Lynx,Polaris,Tidningen Snöskoter,Svedea"],
  ["hyrbil,bilhyra,hyra bil,rental car,rent a car,rent-a-wreck", "Hertz,Avis,Europcar,SIXT,OKQ8,Circle K,GoMore,hyrbil"],
  ["tjänstebil,privatleasing,leasa bil,company car", "Volvo Cars,Tesla,Volkswagen,Kia,Driversnote,leasing"],
  ["månadskort,busskort,periodkort,färdtjänst,sl-kort 30 dagar,24-timmarsbiljett,24 timmars biljett,dygnsbiljett,månadsbiljett,ungdomsbiljett,ungdomskort,resa kollektivt,åka kollektivt,keolis,nobina", "SL,Västtrafik,Skånetrafiken,UL,månadskort"],
  ["åka buss,buss,bus", "SL,Västtrafik,Skånetrafiken,UL,FlixBus,buss"],
  ["duo-biljett,duobiljett,malmöexpressen,spårvagn lund", "Skånetrafiken"],
  ["sl-kort,sl biljett,sl student", "SL"],
  ["lund c,malmö c,lunds central,malmö central", "Skånetrafiken,SJ,Öresundståg"],
  ["stockholm c,stockholms central,centralstation,centralstationen", "SJ,SL,Mälardalstrafik,Arlanda Express"],
  ["göteborg c,uppsala c,umeå c", "SJ,Västtrafik,UL,Norrtåg"],
  ["svea taxi", "Uber,Bolt,Taxi Stockholm,Green SM,Cabonline,taxi"],
  ["flygtaxi,airport taxi", "Cabonline,Taxi Stockholm,flygtaxi"],
  ["sturup,malmö airport,malmö flygplats", "Swedavia,Vy flygbussarna,Taxi Skåne"],
  ["trafiken.nu,trafikinfo", "Trafikverket,Waze,Google Maps"],
  ["apple maps", "Apple,Google Maps,Waze"],
  ["google flights,flygbiljett,flygbiljetter,billiga flyg,cheap flights", "Skyscanner,momondo,SAS,Norwegian,Ryanair,flygbiljetter"],
  ["bra flyg,braathens", "SAS,Norwegian"],
  ["laddkort,laddstation,laddapp,ladda elbil", "ChargeFinder,Recharge,Mer,IONITY,Vattenfall InCharge,Circle K,Monta,Elton,laddstation"],
  ["parkeringsapp,interpark,parkeringsbolag", "EasyPark,Parkster,Aimo Park,parkering"],
  ["hyra släp,släp,släpvagn,trailer rental,studentflak,student flak", "Freetrailer,Hygglo,Circle K,OKQ8,Studentskylt,Studentio"],
  ["charter,charterresa,studentresa,mixx travel", "Ving,TUI,Apollo,Sunweb,resebyrå"],
  ["resebyrå,travel agency", "Ticket,Ving,resebyrå"],
  ["sta travel,backpacking", "KILROY,resebyrå"],
  ["weekend trip,weekendresa", "Booking.com,Airbnb,SJ,Norwegian,HotelSpecials"],
  ["hotell,hotel,hotels,at six,downtown camper,ett hem", "Booking.com,Hotels.com,Scandic,Strawberry,hotell"],
  ["fjällvandring,hiking,vandring,friluft", "Naturkompaniet,STF,Outnorth,XXL,Fjällräven,Haglöfs,friluft,vandring"],
  ["hyra skidor,skiduthyrning,ski rental", "SkiStar,Intersport,Stadium,XXL"],
  ["bike repair,cykelverkstad,punktering,cykelreparation", "Sportson,cykelverkstad,däck,Biltema,cykelbutik,Assistancekåren"],
  ["ishall,skridsko,skridskor,ice rink,ice skating", "SkatePro,Stadium,XXL,Intersport,skridskor"],
  ["bio,biograf,cinema,royal bio", "Filmstaden,Nordisk Film Bio,Svenska Bio,Cineville,Folkets Bio,biograf"],
  ["teater,theatre,theater,china teatern", "Dramaten,Södra Teatern,Showtic,Nortic,teater"],
  ["parks and resorts,nöjespark,amusement park", "Gröna Lund,Liseberg,Kolmården,Furuvik,Skara Sommarland,nöjespark"],
  ["festival,festivaler,festivals,big slap,rix fm festival,peace & love", "Ticketmaster,Tickster,Way Out West,Sweden Rock Festival,festival"],
  ["arcade,arkad,arkadhall", "O'Learys,Prison Island,Apple Arcade,Output,arkadspel"],
  ["bowling,bowlinghall,strike & co", "Birka Bowling,Big Bowl,O'Learys,bowling"],
  ["fångarna på fortet,äventyrshus", "Prison Island,Boda Borg,Activate"],
  ["karaoke", "Singa,KaraFun,Smule,karaoke"],
  ["minigolf,äventyrsgolf,mini golf", "Golfbaren,O'Learys,First Camp"],
  ["trampolinpark,trampoline park,trampoline", "JumpYard,Rush Trampolinpark"],
  ["fallskärm,fallskärmshopp,skydiving", "Bodyflight,Live it"],
  ["gymmet,utegym,outdoor gym,fresh fitness,sthlm fitness", "SATS,Nordic Wellness,Fitness24Seven,Friskis & Svettis,gym"],
  ["crossfit nordic", "CrossFit,gym"],
  ["barre,barrecode,delight studio,yogastudio,yoga studio", "Yogayama,SATS,yoga"],
  ["gymnastik,judo,cheer,cheerleading,karate,ungdomsidrott", "laget.se,Spond,SportAdmin,Stadium,Friskis & Svettis"],
  ["dans,dance,dansskola,dansskolan,dance class,danskurs", "Balettakademien,STEEZY,Kulturama,SATS,Friskis & Svettis"],
  ["tennis,padel,padel united,we are padel", "MATCHi,Playtomic,Court22,Padel Mates,Stadium"],
  ["badminton,squash", "MATCHi,Playtomic,Stadium"],
  ["klubb,nattklubb,club,nightclub,spy bar", "nattklubb"],
  ["bar,barer,bars,pub,pubar,the public", "O'Learys,harryspub,The Bishops Arms,Pitcher's,BrewDog,pub"],
  ["pub umeå,bar umeå,studentbar umeå,krog umeå,nattklubb umeå,allstar umeå,harlem umeå", "Rex Umeå,Gotthards Krog,Pitcher's,O'Learys"],
  ["aq-va-kul,simhall malmö", "Hylliebadet"],
  ["sittning,nollning,insparken,sångbok,valborg", "Studentlund,studentliv,studentnation"],
  ["overallmärken,märken,ouvve,ovve,studentoverall", "Studentlund,studentkår"],
  ["studentskiva", "Partykungen,Ticketmaster,Studentio,Studentskylt"],
  ["globen,avicii arena", "Stockholm Live"],
  ["konsertlokal,venue,venues", "Stockholm Live,Malmö Arena,Got Event,Debaser,Södra Teatern"],
  ["hyra lokal,lokal,festlokal,mötesrum,event space", "Convendum,United Spaces,No18,Epicenter,Mindpark"],
  ["hyra lager,hyra förråd,förråd,storage unit,self storage,magasinering", "Shurgard,Pelican Self Storage,Green Storage,Vinden"],
  ["shl,fantasy shl,fantasy hockey,örebro hockey,luleå hockey,timrå ik,leksands if", "SHL,SHLive,TV4 Play,HockeyAllsvenskan,Swehockey,ishockey"],
  ["allsvenskan,min fotboll,gais,kalmar ff,halmstads bk,degerfors if", "Allsvenskan Live,Ticketmaster,Fotbollskanalen,laget.se"],
  ["arsenal,chelsea,manchester city", "Viaplay,Flashscore,FotMob,OneFootball"],
  ["football tickets,fotbollsbiljetter", "Ticketmaster,AIK,Hammarby,Djurgården,Malmö FF,IFK Göteborg,Allsvenskan Live"],
  ["umeå simhall,simhall umeå,badhus umeå", "Navet,IKSU,Umeå kommun"],
  ["isbana,malmö skridskohall,skridskohall", "Kockum Fritid,Stockholms stad,Göteborgs Stad,Malmö stad"],
  ["isbad,kallbad,strand,beach,badplats", "Ribersborgs Kallbadhus,Malmö stad"],
  ["skidhyra,skidpass,liftkort,ski pass", "SkiStar,Kläppen,Idre Fjäll,Bydalsfjällen,Kungsberget,Intersport"],
  ["skoterleder,skoterkarta,skoterled,snowmobile trails", "Skoterleden,Friåk Skoterkarta,Polaris,Tidningen Snöskoter,Svedea"],
  ["handbollsbiljett,handbollsbiljetter,handboll", "LUGI Handboll,H43 Lund,Ticketmaster"],
  ["jiu jitsu,bjj,brottning,mma", "Fightbox,UFC Fight Pass,Nordic Wellness,kampsport"],
  ["crossfit", "CrossFit,SATS,Nordic Wellness,Fitness24Seven,Friskis & Svettis,STC,Actic,Member 24"],
  ["personal trainer,pt,personlig tränare", "SATS,Nordic Wellness,Fitness24Seven,Friskis & Svettis,STC,Actic,Member 24,Trainerize"],
  ["dart,dart app", "DartCounter,DartsOn,Autodarts,Dartsmind,Birka Bowling,Viaplay"],
  ["keramikkurs,studiecirkel,kvällskurs,folkhögskola", "Folkuniversitetet,Medborgarskolan,ABF,Studiefrämjandet,Studieförbundet Vuxenskolan,Sensus"],
  ["svenska för invandrare", "sfi"],
  ["studentpub,student pub,nationspub", "Studentlund,Malmö Nation,studentnation,O'Learys"],
  ["spöhus,haunted house,berg och dalbana", "Liseberg,Gröna Lund,Skara Sommarland"],
  ["spelhall,arcade hall", "O'Learys,Prison Island,Output"],
  ["brädspelscafé,brädspelskafé,board game cafe", "World of Board Games,Science Fiction Bokhandeln,O'Learys"],
  ["museum,museer,museums", "Moderna Museet,Vasamuseet,Fotografiska,Nationalmuseum,Nordiska museet,ABBA The Museum,museum"],
  ["library,library card,bibliotek,bibliotekskort,lånekort", "Libby,Stockholms stad,Göteborgs Stad,Malmö stad,Cineasterna,Väven,bibliotek"],
  ["summer camp,kollo,sommarläger", "Scouterna,KFUM,4H,Hello World!"],
  ["date night,dejtkväll", "Filmstaden,TheFork,Pinchos,O'Learys,restaurang"],
  ["buss till flygplatsen,flygbuss,flygbussen,airport bus,bus to the airport", "Vy flygbussarna,Arlanda Express,SL,Skånetrafiken,Västtrafik"],
  ["night bus,nattbuss,nattåg", "SL,Västtrafik,Skånetrafiken,UL"],
  ["båt till gotland,färja till gotland,gotlandsbåten,gotlandsfärjan", "Destination Gotland"],
  ["färja,färjor,färjebiljett", "Stena Line,Viking Line,Tallink Silja,Destination Gotland,Birka Gotland,Öresundslinjen,Eckerö Linjen"],
  ["tåg till köpenhamn,train to copenhagen,tågkort köpenhamn,danmarksresa", "Öresundståg,Skånetrafiken,Rejsekort,Öresundsbron,Öresundslinjen,DSB,SJ"],
  ["resa till grekland,resa till spanien,solsemester,sista minuten,last minute", "Ving,TUI,Apollo,Sunweb,Airbnb,Booking.com"],
  ["movia", "Rejseplanen,Rejsekort,DSB"],
  ["lidingöbanan,spårvagn stockholm", "SL"],
  ["skolkort,pendlarkort,skolbiljett", "SL,Västtrafik,Skånetrafiken,UL,Ultra Umeå,Östgötatrafiken,Mälardalstrafik"],
  ["rent a bike,hyra cykel,cykeluthyrning,bike rental,lånecykel", "Lime,Voi,Donkey Republic,Swapfiets,Bolt,MoveByBike"],
  ["bolt bikes", "Bolt,Lime,Voi,Ryde,Dott"],
  ["elsparkcykel,elsparkcyklar,elscooter,electric scooter", "Bolt,Lime,Voi,Ryde,Dott,elsparkcykel"],
  ["sunfleet,volvo on demand,volvo car mobility,m volvo,car sharing,bilpool", "Volvo Cars,KINTO Share,GoMore,Getaround,OK Bilpool,bilpool"],
  ["cykel,cyklar,bicycle", "Lime,Voi,Donkey Republic,Sportson,Cykloteket,Specialized,Strava,XXL,cykel"],
  ["mc,motorcykel", "McDonald's,Ducati,Harley-Davidson,Triumph Motorcycles,motorcykel"],
  ["mc-skola,mc-kort,mc kort,motorcycle licence", "My Driving Academy,Körkortonline.se,Trafikverket,Ta Körkort"],
  ["moped bensin", "Circle K,OKQ8,Preem,bensinstation"],
  ["saab", "Saab,Biltema,Mekonomen,Bilprovningen"],
  ["continental", "Däckia,Euromaster,Vianor,Däck365"],
  ["trav,horse racing", "ATG,Travronden,Trotmob"],
  ["premier inn", "Booking.com,Hotels.com,Scandic"],
  ["surfing,surfa vågor", "Surfline,Blue Tomato"],
  ["affärsresor,business travel,tjänsteresa", "Navan,Perk,SJ,SAS,Scandic"],
  ["taxi umeå,taxi i umeå", "Umeå Taxi,Cabonline"],
  ["umeå lokaltrafik", "Ultra Umeå"],
  ["arena umeå,umeå idrott,umeå energi arena", "Umeå IK,IKSU,Ticketmaster,Umeå kommun"],
  ["lunds arena,sparbanken skåne arena", "LUGI Handboll,H43 Lund,Ticketmaster"],
  ["modo,modo hockey", "MoDo Hockey,HockeyAllsvenskan,SHL,Swehockey"],
  ["körjournal,körlogg,mileage log", "Driversnote,Fuelio,Drivvo,körjournal"],
  // Money, home and paperwork
  ["kort,bankkort,card", "bankkort,betalkort,kreditkort,Revolut,Lunar"],
  ["uttag,bankomat,atm,ta ut pengar", "Bankomat,Swedbank,Nordea,SEB,Handelsbanken"],
  ["företagskonto,företagsbank,business bank,business account", "Lunar,Revolut,Northmill Bank,Wise,SEB,Swedbank,Handelsbanken,Nordea"],
  ["företagslån,business loan", "Qred,Froda,Capcito,företagslån,SEB,Swedbank,Handelsbanken,Nordea"],
  ["cykelförsäkring,bike insurance", "If,Hedvig,Folksam,Länsförsäkringar"],
  ["revisor,accountant,redovisningsbyrå", "Aspia,Ludvig & Co,Azets,revisor,redovisning"],
  ["betallösning,betalväxel,payment gateway", "Stripe,Klarna,Swedbank Pay,Kustom,Qliro,PayPal,Square,ta betalt"],
  ["fakturaapp,fakturering,invoice app", "fakturering"],
  ["budget app,budgetapp,budget", "budget,budgetapp"],
  ["inkasso,debt collection", "Kronofogden,inkasso"],
  ["depositionen,deposition,bostadsdeposition,deposit", "Qasa,hyresvärd"],
  ["roommate,flatmate,rumskompis", "inneboende,Qasa"],
  ["realtor,mäklare,real estate agent", "mäklare"],
  ["daycare,förskola,preschool", "förskola,förskoleavgift"],
  ["party membership", "politiskt parti"],
  ["member fee,föreningsavgift", "medlemsavgift"],
  ["lawyer,jurist,advokat", "Lexly,Familjens Jurist,jurist"],
  ["pant,panta,pantning", "Pantamera,pant"],
  ["paket,package", "PostNord,DHL,Instabox,Budbee,paket"],
  ["frimärken,stamps", "PostNord"],
  ["moské,mosque", "Islamic Relief"],
  ["tjäna pengar,make money,surveys,enkäter", "Freecash,extrajobb,enkäter"],
  ["bankgirot,bankgiro,plusgiro,autogiro", "Swish,Swedbank,Nordea,SEB,Handelsbanken"],
  ["bankapp,mobilbank,nätbank", "Swedbank,Nordea,SEB,Handelsbanken,Revolut,Lunar"],
  ["digital bank,neobank", "Revolut,Lunar,Northmill Bank,Klarna,N26,bunq"],
  ["minilån,snabblån,smslån,sms-lån", "Brixo,Loanstep,Ferratum,snabblån"],
  ["first card,ready credit,ge money", "kreditkort"],
  ["coop mastercard", "Coop,re:member"],
  ["split payments,split the bill,dela nota,dela notan", "Klarna,Splitwise,Swish,Tricount,Settle Up,Splid"],
  ["visa", "Visa,Migrationsverket,ESTA"],
  ["terminsavgift", "Studentlund,CSN,terminsavgift"],
  ["stocks,aktier", "Avanza,Nordnet,SAVR,aktier"],
  ["ansvarsförsäkring,personalförsäkring,företagsförsäkring,business insurance", "If,Trygg-Hansa,Länsförsäkringar,Folksam,Gjensidige"],
  ["arbetsgivaravgift,arbetsgivaravgifter", "Skatteverket,Fortnox,Bokio,Visma"],
  ["skatt,tax,tax software,skatteprogram,hobbyverksamhet", "Skatteverket,Fortnox,Bokio,Ludvig & Co"],
  ["årsredovisning,annual report", "Bolagsverket,Fortnox,Bokio,Aspia,Allabolag"],
  ["aktiekapital,aktiebok,firmatecknare,organisationsnummer,styrelse,registreringsbevis", "Bolagsverket,Svenska Standardbolag,Allabolag,Lexly"],
  ["traktamente,resekostnader,reseräkning,travel expenses", "Skatteverket,Pleo,Fortnox,Navan,SJ"],
  ["kontokort företag,företagskort,company card", "Pleo,Mynt,Eurocard,Qred,företagskort"],
  ["payroll,lönesystem,löneprogram", "Fortnox,Bokio,Visma,Spiris,Kleer,Hogia,lön,payroll"],
  ["eori,tull,customs", "Tullverket,Skatteverket"],
  ["copyright,upphovsrätt,varumärke,trademark,patent", "PRV,Stim"],
  ["svenskt näringsliv,arbetsgivarorganisation", "Företagarna,Svensk Handel"],
  ["småföretagarnas,egenföretagarnas a-kassa,småföretagare a-kassa", "Småföretagarnas a-kassa"],
  ["folkbokföring,personbevis", "Skatteverket"],
  ["invandring,immigration,uppehållstillstånd,residence permit", "Migrationsverket"],
  ["hemtjänst,äldreomsorg", "Stockholms stad,Göteborgs Stad,kommun"],
  ["postbox,postlåda,boxadress", "PostNord,Regus,Convendum"],
  ["virtual office,företagsadress,virtuellt kontor", "Regus,Convendum,WeWork"],
  ["retursedel,returer,returns,retur", "PostNord,Instabox,Budbee,DHL,AfterShip,Loop Returns,returer"],
  ["flyttfirma,moving company,flytthjälp,movers", "Flytta.se,Offerta,Servicefinder,Freetrailer,Tiptapp"],
  ["städade hem,städfirma,städhjälp,städning,cleaning", "Hemfrid,Freska,HomeMaid,TaskRunner"],
  ["hyresrätt,hyresrätter,rental apartment", "Bostadsförmedlingen Stockholm,HomeQ,Boplats Göteborg,Boplats Syd,Qasa,hyresrätt"],
  ["elskling,jämföra elpriser", "Elskling,Zmarta,Vattenfall,E.ON,Fortum,Tibber"],
  ["ritning,floor plan,planritning", "Planner 5D,IKEA,Autodesk AutoCAD,SketchUp"],
  ["kårkortet,kårkort,kårleg,kårlegitimation,malmö studentkår,studentkåren malmö,studentkår", "Mecenat,Studentkortet,studentkår"],
  ["lund university,lunds universitet", "Studentlund,Lunds Naturvetarkår,Lunds Doktorandkår,TLTH,LundaEkonomerna"],
  ["studentum,södertörns högskola", "CSN,UHR Högskoleprovet,Studentlitteratur,Mecenat"],
  ["bemanning,bemanningsföretag,staffing", "Academic Work,Manpower,Adecco,Randstad,StudentConsulting,extrajobb"],
  ["platsannons,jobbannons,job ad,job ads", "LinkedIn Premium,Indeed,Teamtailor,Blocket,Ledigajobb.se"],
  ["passerkort,hemnyckel,room key,digital key,mobil nyckel,digital nyckel,nyckelapp,hotellnyckel,öppna dörren,dörrkod", "AirKey,Yale Home,Nuki,Aptushome,Parakey,Accessy,Unloc,SALTO JustIN Mobile"],
  ["avsluta abonnemang,cancel subscription,säga upp abonnemang", "Zlantar,Klarna"],
  ["internationella samtal,ringa utomlands,international calls", "Rebtel,Yolla,Talk360,WhatsApp,Viber"],
  ["sim only", "Telia,Hallon,Vimla,Comviq,Halebop,simkort"],
  ["internet,bredband,broadband", "Telia,Bahnhof,Bredband2,Ownit,Tele2,Telenor,Tre,bredband"],
  ["lån,låna pengar,loan,loans,borrow money", "Swedbank,Nordea,SEB,Handelsbanken,Lendo,Zmarta,SBAB,CSN,låna pengar,privatlån"],
  ["kreditkort,credit card,credit cards", "American Express,Swedbank,re:member,Bank Norwegian,Nordea,SEB,Klarna,Handelsbanken,kreditkort"],
  ["diners club", "American Express,Visa,Mastercard,Eurocard"],
  ["billån,car loan,car finance", "Santander,LF Finans,Volvofinans Bank,Swedbank,Nordea,SEB,Handelsbanken,billån"],
  ["valutapåslag,resekort,travel card", "Revolut,Wise,Swedbank,Nordea,SEB,Handelsbanken"],
  ["valutaväxling,växla pengar,currency exchange", "FOREX,Wise,Revolut,ChangeGroup"],
  ["send money abroad,skicka pengar utomlands,send money", "Wise,Western Union,Remitly,Revolut,Taptap Send"],
  ["aktieapp,aktieappar,stock app", "Avanza,Nordnet,SAVR,Montrose,aktier"],
  ["kryptobot,crypto bot", "Coinbase,Binance,Kraken,Safello,Revolut"],
  ["blockchain,web3", "MetaMask,Phantom,Coinbase,Ledger"],
  ["salary,lönesamtal,lönestatistik", "Unionen,Skatteverket,Fortnox,Lönesmart,Ratsit,StudentConsulting"],
  ["lön,löner,löneförhöjning", "Fortnox,Bokio,Visma,Unionen,Skatteverket,Lönesmart,Spiris,Kleer,Hogia"],
  ["child support,barnbidrag,underhåll,underhållsbidrag,föräldrapenning,vab,sjukpenning", "Försäkringskassan"],
  ["divorce,skilsmässa,äktenskapsförord", "Sveriges Domstolar,Lexly,Familjens Jurist"],
  ["adressändring,change of address", "Skatteverket,PostNord,Flytta.se"],
  ["eftersändning,flyttlåda,flyttlådor,moving boxes", "PostNord,Flytta.se,Skatteverket,Clas Ohlson"],
  ["pass,passport", "Polisen,Fotoquick,SverigeID,UD Resklar,Xbox Game Pass,Google Play Pass"],
  ["fortkörningsböter,böter,speeding ticket", "Polisen,Transportstyrelsen"],
  ["tv-licens,tv licens,radiotjänst", "Skatteverket,SVT Play"],
  ["trossamfund,kyrkoavgift,church", "Svenska kyrkan,kyrka"],
  ["tipset,stryktipset,europatipset,måltipset", "Svenska Spel"],
  ["telefonräkning,phone bill,mobilräkning,surfpott,mer surf", "Telia,Tele2,Comviq,Hallon,Vimla,Telenor,Tre,Halebop"],
  ["internet bill,wifi bill", "Telia,Bahnhof,Bredband2,Tele2,Telenor,Tre,Ownit"],
  ["månadshyra,hyran,hyresavi", "SSSB,HSB,Hyresgästföreningen,Qasa,hyra"],
  ["studentlya,studentlägenhet,studentrum,student housing", "SSSB,AF Bostäder,SGS Studentbostäder,Heimstaden,Qasa,studentbostad"],
  ["studentboende malmö,studentbostad malmö,studentlägenhet malmö", "Bopoolen,MKB,Boplats Syd,Heimstaden"],
  ["sommarjobb,summer job,summer jobs", "Ledigajobb.se,Arbetsförmedlingen,LinkedIn Premium,StudentConsulting,Indeed"],
  ["monster jobb", "Indeed,LinkedIn Premium,Ledigajobb.se"],
  ["csn", "CSN"],
  ["post,posten,skicka paket", "PostNord,DHL,Instabox,Budbee,UPS,FedEx"],
  // Screens, games and people
  ["video games,videospel,gaming", "Steam,PlayStation,Xbox,Nintendo,Webhallen,gaming"],
  ["gta", "gta,Grand Theft Auto"],
  ["fifa", "EA SPORTS FC"],
  ["poker", "Svenska Spel,Unibet,bet365,Zynga Poker,Pokerist,PokerStars,poker"],
  ["racingspel,bilspel,racing game", "bilspel,racing"],
  ["solitaire,patiens,harpan", "Solitaire,patiens,Solitaire Grand Harvest,Disney Solitaire"],
  ["yatzy,yahtzee,backgammon,mahjong,ludo", "Yatzy,Ludo King,Yalla Ludo,Board Game Arena,brädspel"],
  ["streaming service,streaming services,streaming", "Netflix,Disney+,HBO Max,Viaplay,streaming"],
  ["kolla film,movie,film", "Netflix,Disney+,HBO Max,film"],
  ["fotbollsmatch,live sport,champions league,premier league", "Viaplay,TV4 Play,fotboll"],
  ["nba", "NBA League Pass,NBA,HBO Max"],
  ["di", "Dagens industri"],
  ["yr,yr väder", "Yr"],
  ["väder,vädret,weather,väderapp", "Klart,SMHI,Yr,Clime,Windy,AccuWeather,CARROT Weather,väder"],
  ["x", "X Premium"],
  ["x api", "Grok,X Premium"],
  ["wa", "WhatsApp"],
  ["smash", "Super Smash Bros. Ultimate,smash burger"],
  ["gaydejting,gay dating,gay", "Grindr,gay"],
  ["ai kompis,ai flickvän,ai girlfriend,ai pojkvän,ai friend", "Replika,Character.AI,Nomi,Tolan,Talkie,ai companion"],
  ["porn,porr", "OnlyFans,Fansly,porr"],
  ["concerts,concerts near me,konsert,konserter", "Ticketmaster,konsert"],
  ["tarot,horoskop,astrology,astrologi", "tarot,astrologi,horoskop"],
  ["amning,breastfeeding", "Huckleberry,amning"],
  ["grilltermometer,köttermometer", "MEATER,Weber"],
  ["uv,uv index", "uv,solkräm,väder"],
  ["fax", "fax,skanna"],
  ["app store,apple store", "Apple"],
  ["no account casino,casino utan konto,kasino,casino,slots,slot", "Svenska Spel,ATG,Unibet,Bet365,LeoVegas,Betsson,Expekt,ComeOn,casino"],
  ["betting,odds,sportbet,william hill", "Svenska Spel,ATG,Unibet,bet365,betting"],
  ["gorilla tag", "Meta Quest"],
  ["robuxkort,robux card", "Roblox,Startselect"],
  ["hypercube,inferno online,gamingcenter", "World of Board Games,Webhallen,DreamHack,gaming"],
  ["gamex,nerdcon,convention", "DreamHack,Comic Con Stockholm,NärCon"],
  ["chess,schack", "Chess.com,Lichess,Chessable,schack"],
  ["flygsimulator,flight simulator", "Microsoft Flight Simulator,Infinite Flight,X-Plane,Aerofly"],
  ["sims,sims mobile,sims freeplay", "The Sims 4"],
  ["anime,stream anime,hidive", "Crunchyroll,Netflix,Shonen Jump,Science Fiction Bokhandeln,anime"],
  ["mangamo", "Shonen Jump,MANGA Plus,manga"],
  ["musikapp,musik,music", "Spotify,Apple Music,YouTube Music,TIDAL,SoundCloud"],
  ["dating,dejting,dating app,dejtingapp,nätdejting,firstdate", "Tinder,Hinge,Bumble,Badoo,happn,Match,dejting"],
  ["ai app,ai appar,ai verktyg,ai tools,ai tool", "ChatGPT,Claude,Google Gemini,Perplexity,Grok,Midjourney"],
  ["photo app,fotoapp,photo editor,redigera bilder", "Picsart,VSCO,Adobe Lightroom,CapCut,Photoroom,photo editing"],
  ["videosamtal,video call,video calls", "Zoom,Google Meet,FaceTime,WhatsApp,Microsoft Teams,Messenger,videosamtal"],
  ["marketplace,köp och sälj", "Facebook,Blocket,Tradera,Vinted,marketplace"],
  ["kalender,calendar", "Google Calendar,Microsoft Outlook,Cal.com,TimeTree,Fantastical,kalender"],
  ["arc,arc browser,browser,webbläsare,web browser", "Google Chrome,Safari,Firefox,Brave,Microsoft Edge,Vivaldi,browser"],
  ["edge", "Microsoft Edge"],
  ["flightradar,flight radar", "Flightradar24"],
  ["opus", "Opus Bilprovning,Claude,OpusClip"],
  ["bebis", "Preglife,bebis"],
  ["babyvakt,babymonitor,baby monitor", "Annie,Bibino,Owlet,Baby Monitor 3G,AlfredCamera"],
  ["fåglar,fågelsång,birds,birdsong", "Merlin Bird ID,Fågelguiden,fåglar"],
  ["norrsken,aurora,northern lights", "aurora,Norrsken House"],
  ["färgläggning,färglägga,målarbok,coloring book,coloring", "Happy Color,Pigment,Lake,Zen Color"],
  ["kvittoskanner,receipt scanner", "Mat Plus,kvitto"],
  ["stämapparat,guitar tuner", "GuitarTuna,Fender,tuner"],
  ["sportkort,trading cards,card scanner", "Collectr,PSA Grading,Topps,samlarkort"],
  ["looksmaxxing,looksmax,face scan", "UMAX,Facetune,YouCam Makeup"],
  ["vana,vanor,habit,habits,habit tracker", "Finch,Habitica,Streaks,Fabulous,vanor"],
  ["myntsamling,coin collecting", "CoinSnap,Myntro Collect"],
  ["plant app,växtapp", "Planta,PictureThis,PlantIn,Plant Nanny"],
  ["skolarbete,läxor,homework,läxhjälp", "Quizlet,Gauth,ChatGPT,Studentlitteratur,läxhjälp"],
  ["tenta,tentor,tentaplugg,exam", "Quizlet,Studocu,Anki,ChatGPT,Studentlitteratur"],
  ["projekt,project,projektverktyg,project management", "Trello,Asana,monday.com,Notion,Linear,Wrike,ClickUp,Basecamp"],
  ["moodle,lärplattform", "Canvas,itslearning"],
  ["ultimate custom night,fnaf world", "Five Nights at Freddy's"],
  ["papa's scooperia,papa's pancakeria,papa's wingeria,papa's bakeria,papa's donuteria,papa's sushiria,papa's taco mia", "Papa's Freezeria"],
  ["bing", "Microsoft Copilot,Bing"],
  ["ne", "Netflix,NE Nationalencyklopedin"],
  ["barcelona", "FC Barcelona"],
  ["the big slap", "Ticketmaster,Tickster"],
  ["svea", "Svea Bank,Svea Pay,Svea Solar"],
  ["skype,teams,teams premium,teams phone", "Microsoft Teams"],
  ["trans", "RFSL,Taimi,HER"],
  ["emotes,emote", "Twitch,OWN3D,Fiverr,Canva"],
  ["voice,ai voice,ai röst", "ElevenLabs,Voicemod,Aqua Voice"],
  ["pixel,google pixel,pixel phone", "Google Store,Pixels,Google One"],
  ["casino slots,slots game", "Slotomania,House of Fun,Jackpot World,Huuuge Casino,casino"],
  ["minecraft mods,mods,modpack", "Minecraft,CurseForge,Overwolf,Nexus Mods"],
  ["gwent", "GWENT,The Witcher 3"],
  ["okey,101 okey,gin rummy,gin rummy stars", "101 Okey,Board Game Arena"],
  ["cat quest,tiny wings,fun run,fun run 4,extra: fun run 4,manor matters,lands of jail,flamingo cards,zoo 2: animal park,pukkins hus", "Apple,Google Play Pass"],
  ["the past within,past within,servant of the lake", "Rusty Lake"],
  ["månkalender,moon calendar,måne", "Sky Tonight,Night Sky,SkyView,Stellarium,Stardust"],
  ["djurläte,djurläten,animal sounds", "Merlin Bird ID,Fågelguiden"],
  ["miracast,chromecast", "Web Video Cast,Google Home,Samsung,LG,Google TV"],
  ["gravid app,gravidapp,gravid,pregnancy app,pregnancy", "Preglife,Flo,Clearblue,Natural Cycles,Mama Mia,graviditet"],
  ["home ai,interior design,inredning app,room design", "Planner 5D,DecAI,Home Design 3D,interior design"],
  ["ai cleaner,smartclean,cleanmyphone,phone cleaner,rensa lagring", "Cleanup,Swipewipe,CleanX,CleanMyMac,CCleaner"],
  ["qr scanner,qr-kod,qr kod,qr code,qr skanner", "QR Code Generator,Uniqode,Flowcode"],
  ["pokemonkort värde,pokémonkort värde,tcg scanner,pokemon card value", "Collectr,TCGplayer,Cardmarket,PriceCharting"],
  ["identifiera mynt,mynt app,coin identifier", "CoinSnap,Myntro Collect"],
  ["romanappar,novel app,romance novels", "Galatea,GoodNovel,Inkitt,Wattpad,Dreame,Webnovel"],
  ["utländska tidningar,foreign newspapers,international news", "The New York Times,Financial Times,Der Spiegel,Le Figaro,The Guardian,Le Monde,PressReader"],
  ["le parisien,der aktionär,de volkskrant,gazzetta dello sport,la gazzetta dello sport,wine spectator", "PressReader,Readly,Zinio"],
  ["green kitchen,vad ska jag äta,mitt i kväll: baka med frida,mitt i kväll,vad blir det för mat", "Köket,ICA,Arla,Paprika,recipe"],
  ["greg,växtskötsel", "Greg,Planta,PlantIn,PictureThis"],
  ["apollo for reddit,reddit app", "Reddit,Narwhal"],
  ["go fly,dji store,dji fly", "DJI"],
  ["folkbladet", "Folkbladet Västerbotten,Norrköpings Tidningar"],
  ["learning to sleep,sleep app", "Headspace,Calm,Sleep Cycle"],
  // Work, school and building things
  ["ai kodning,ai coding,kodassistent,coding assistant,code assistant", "Claude,Grok Build (Cursor),GitHub,Lovable,vibe coding"],
  ["rider", "JetBrains"],
  ["docker,containers", "Docker"],
  ["kubernetes,container hosting", "Google Cloud,Amazon Web Services,Microsoft Azure,DigitalOcean"],
  ["database,databas,databaser,sql,postgres", "Supabase,Neon,MongoDB,PlanetScale,Upstash,databas"],
  ["mysql", "PlanetScale,Amazon Web Services,DigitalOcean,databas"],
  ["redis", "Redis,Upstash"],
  ["monitoring,uptime,observability", "Sentry,Datadog,Better Stack,Grafana,monitoring"],
  ["övervakning", "övervakningskamera,Sentry,Better Stack,Datadog"],
  ["feature flags,ab test,a/b testing", "PostHog,LaunchDarkly,Statsig"],
  ["analytics,webbanalys,web analytics", "Google Analytics,Mixpanel,Amplitude,Hotjar,PostHog,analytics"],
  ["sms", "46elks,Sinch,Twilio,sms"],
  ["auth,authentication", "Clerk,Auth0,Supabase,Firebase"],
  ["ui,ux,prototyp,prototype,wireframe", "Figma,Sketch,Framer,Mobbin,ProtoPie,Penpot,Dribbble"],
  ["mockup,mockups", "Figma,Canva,Printful,Placeit,Envato,Sketch"],
  ["icons,ikoner,icon", "Noun Project,Flaticon,Icons8,Font Awesome,Magnific (Freepik)"],
  ["podcast hosting,poddverktyg,podcast tools,göra podd", "Acast,Spotify for Creators,Riverside,Descript,Buzzsprout"],
  ["streaming software,streamingprogram", "OBS Studio,Streamlabs,StreamYard,Restream"],
  ["kamerautrustning,camera gear,kamera", "Scandinavian Photo,Cyberphoto,Goecker,Kjell & Company,kamera"],
  ["ljus,studioljus,lights", "Philips Hue,Elgato,Godox,Aputure,belysning"],
  ["fillagring,file storage,cloud storage", "Dropbox,Google One,iCloud+,OneDrive,WeTransfer,molnlagring"],
  ["transcription,transcribe,transkribering", "Otter.ai,TurboScribe,Plaud,Good Tape,transkribering"],
  ["röstinspelning,voice recorder,voice memo", "Plaud,TurboScribe,Otter.ai,transkribering"],
  ["video redigering,videoredigering", "CapCut,videoredigering"],
  ["översättning,översätta,translate,translation,google översätt", "Google Translate,DeepL,Lokalise,Weglot,översättning"],
  ["whisper", "OpenAI API,Wispr Flow,Superwhisper"],
  ["sora", "ChatGPT"],
  ["influencer,influencers", "Collabstr,Instagram,TikTok,LTK,Gigapay"],
  ["pitch deck,presentation,slides", "Pitch,Canva,Gamma,Microsoft PowerPoint,Google Slides,Microsoft 365"],
  ["whiteboard", "Miro,FigJam,Figma,Mural,Excalidraw"],
  ["coworking,kontorsplats,office space", "WeWork,Convendum,United Spaces,Epicenter,Regus,Helio"],
  ["tidrapportering,time tracking,tidrapport", "Toggl,Clockify,Harvest,Timely,tidrapportering"],
  ["crm", "HubSpot,Salesforce,Pipedrive,Lime CRM,crm"],
  ["sales,säljverktyg", "HubSpot,Salesforce,Pipedrive,Apollo.io"],
  ["seo", "Ahrefs,Semrush,Surfer SEO,Moz,SE Ranking,seo"],
  ["pos,kassasystem,point of sale", "PayPal POS (Zettle),SumUp,myPOS,Square,kassasystem"],
  ["möten,möte,mote,meetings,videomöte", "Teams,Zoom,Google Meet,Webex,Granola,Cal.com"],
  ["växel,telefonväxel,företagsväxel", "Telavox,Dstny,Soluno,Telia"],
  ["webbshop,starta webbshop", "Shopify,webbshop,hemsidebyggare"],
  ["image tools,stable diffusion,dreamstudio", "Stability AI,ai image"],
  ["ssl,ssl certifikat,ssl cert,ssl certificate", "Cloudflare,Loopia,one.com,Namecheap,GoDaddy"],
  ["aso,app store optimization", "AppTweak,Sensor Tower,Apple Ads,AppsFlyer"],
  ["overlay,overlays,stream overlay", "StreamElements,Streamlabs,OBS Studio,Canva"],
  ["webhook,webhooks", "Zapier,Make,n8n,Pipedream"],
  ["sfx,ljudeffekter,sound effects", "Epidemic Sound,Artlist,Pond5,Uppbeat,sound effects"],
  ["b-roll,broll,stock video,stock footage", "Storyblocks,Artlist,Pond5,Pexels,Adobe Stock"],
  ["stockbilder,bildlicens,stock photos,stock images,bildbank", "Shutterstock,Adobe Stock,iStock,Getty Images,Unsplash+,Pexels,stock photos"],
  ["musik till video,royalty free music,bakgrundsmusik,royaltyfri musik,musiklicens", "Epidemic Sound,Artlist,Uppbeat,Musicbed,Soundstripe,SOUNDRAW,royalty free music"],
  ["typsnitt,font,fonts,typsnittslicens", "Google Fonts,Adobe Creative Cloud,MyFonts,typsnitt"],
  ["produktfoto,produktbilder,product photos,product photography", "Photoroom,Canva,Adobe Photoshop,Pixelcut"],
  ["hyra kamera,rent camera,kamerauthyrning,camera rental", "Hygglo,Scandinavian Photo,CyberPhoto,Goecker"],
  ["fotostudio,studiohyra,hyra studio,podcaststudio,photo studio", "Hygglo,Scandinavian Photo,Convendum"],
  ["ring light,ringlampa,led panel,ledpanel,videoljus", "Elgato,Godox,Aputure,Nanoleaf,Kjell & Company"],
  ["mic,mikrofon,microphone,wireless mic,trådlös mikrofon,mygg,myggmikrofon,lav mic", "RØDE,Shure,DJI,Sennheiser,mikrofon"],
  ["drone,drönare", "DJI,Elgiganten,Scandinavian Photo,CyberPhoto,Hobbex"],
  ["color grading,lut,luts,färgkorrigering", "DaVinci Resolve,Adobe Premiere,Final Cut Pro,Motion Array"],
  ["tryckeri,print shop", "VistaPrint,Helloprint,MOO,Pixartprinting,Flyeralarm,Onlineprinters"],
  ["ugc,ugc creator", "Collabstr,Billo,Fiverr,Modash,Arcads"],
  ["ad creative,ad creatives", "AdCreative.ai,Canva,Arcads,Foreplay,Motion (creative analytics)"],
  ["sell on tiktok,tiktok shop", "TikTok,TikTok Ads,Kalodata"],
  ["distribute music,music distribution,släppa musik,release music", "DistroKid,TuneCore,Amuse,CD Baby,UnitedMasters,Ditto Music"],
  ["recruiting,recruitment,rekrytering", "LinkedIn Premium,Indeed,Teamtailor,rekrytering"],
  ["hr,hr system,hr-system", "Personio,Teamtailor,Flex HRM,Quinyx,Planday,Deel,Visma,Fortnox"],
  ["investerare,venture capital,riskkapital,accelerator,hackathon,sponsor", "Almi,Norrsken House,Startup People (SUP46),Tessin,Kickstarter,Crunchbase"],
  ["startup,startups", "Sifted,Startup People (SUP46),Norrsken House,Almi,Breakit"],
  ["kontorsfrukt,kontorskaffe,office coffee", "Mathem,Löfbergs,Nespresso,ICA"],
  ["sms marketing,sms utskick,sms-utskick", "46elks,Klaviyo,Omnisend,Brevo,Voyado,Rule,Ungapped"],
  ["push notiser,push notifications", "OneSignal,Firebase,Pusher,Knock,Courier"],
  ["email api,transactional email,mejl api", "Resend,Mailgun,Postmark,Brevo,Customer.io,Amazon Web Services,Twilio"],
  ["företagsmail,företagsmejl,company email,business email,email hosting,mejlhotell", "Google Workspace,Microsoft 365,Proton Mail,Fastmail,Zoho,one.com,Loopia"],
  ["mail,mejl,email,e-post,jobbmejl,jobbmail", "Microsoft Outlook,Gmail,Proton Mail,iCloud+,mail"],
  ["bokningssystem,booking system,bokning", "Bokadirekt,Timma,Calendly,Cal.com,Setmore,Bookly,bokning"],
  ["arbetsschema,personalschema,schema jobb,shift schedule,schemaläggning", "Quinyx,Planday,Personalkollen,Caspeco,arbetsschema"],
  ["social media scheduler,schemalägga inlägg", "Buffer,Later,Hootsuite,Metricool,Planoly,Loomly,Planable"],
  ["community platform", "Skool,Circle,Discord Nitro,Whop,Mighty Networks"],
  ["online course platform,sell courses,sälja kurser", "Kajabi,Teachable,Thinkific,Skool,Udemy"],
  ["form builder,formulärverktyg", "Typeform,Tally,Jotform,Google Forms,Fillout,Paperform"],
  ["survey,enkät,enkätverktyg", "SurveyMonkey,Typeform,Google Forms,Netigate,survey"],
  ["ide,code editor,kodredigerare,kodeditor", "Visual Studio Code,Grok Build (Cursor),Zed,Sublime Text,JetBrains,Visual Studio"],
  ["fine tuning,finetuning", "OpenAI API,Hugging Face,Together AI,Fireworks AI"],
  ["security audit,penetration test,pentest,säkerhetstest", "Vanta,Snyk"],
  ["design system,designsystem", "Figma,Tailwind Plus,Untitled UI"],
  ["user testing,användartest,usability test", "Figma,Hotjar,Microsoft Clarity"],
  ["conference,konferens,mässa", "Eventbrite,Meetup,Ticketmaster,konferens"],
  ["automat,varuautomat,vending machine", "Selecta,Pressbyrån,7-Eleven"],
  ["domänregistrering,domännamn registrering,registrera domän,köpa domän,domännamn,domän,domain name", "Loopia,one.com,Cloudflare,GoDaddy,Namecheap"],
  ["kassa,kortbetalning", "PayPal POS (Zettle),SumUp,myPOS,Square,Onslip,Stripe,kassasystem"],
  ["kvittoskrivare,receipt printer", "PayPal POS (Zettle),SumUp,Zebra,Kjell & Company"],
  ["bygga hemsida,skapa hemsida,gör egen hemsida,build a website", "Wix,Squarespace,WordPress.com,Framer,Webflow,Lovable,Shopify"],
  ["app store fee,developer account,utvecklarkonto", "Apple Developer Program,Google Play Console"],
  ["datagrip,rubymine,goland,resharper", "JetBrains"],
  ["tinkerwell,envoyer,herd laravel,laravel nova,laravel vapor,ray spatie", "Laravel"],
  ["invision", "Figma,Miro"],
  ["vertex ai", "Google Cloud,Google AI Studio"],
  ["amazon bedrock,route 53,bedrock,cloudfront", "Amazon Web Services"],
  ["cms,headless cms", "WordPress.com,Sanity,Contentful,Storyblok,Strapi,cms"],
  ["linux", "Ubuntu,Red Hat,OrbStack,VirtualBox,UTM"],
  ["visselblåsning,whistleblowing", "WhistleB"],
  ["backlink,backlinks,länkbygge", "Ahrefs,Semrush,Moz"],
  ["pr,press,pressmeddelande,press release,public relations", "Mynewsdesk,Cision,Meltwater"],
  ["frilansuppdrag,frilansjobb,freelance,gig,uppdrag", "Fiverr,Upwork,Malt,Brainville,Verama"],
  ["kamerahyra", "Hygglo,Scandinavian Photo,CyberPhoto,Goecker"],
  ["klippprogram,klippa video,video editor", "CapCut,DaVinci Resolve,Adobe Premiere,Final Cut Pro"],
  ["bakgrundsborttagning,vit bakgrund,ta bort bakgrund,remove background", "Photoroom,Pixelcut,Canva,Adobe Photoshop"],
  ["sälja presets,sell presets,sälja digitala produkter,digital products", "Gumroad,Payhip,Lemon Squeezy,Sellfy,Etsy"],
  ["shopify theme,shopify tema,shopify themes", "Shopify,Envato,Debutify"],
  ["shopify email,shopify pos,shopify payments", "Shopify"],
  ["dropship,dropshipping", "Shopify,AutoDS,DSers,Zendrop,Spocket,CJdropshipping,BigBuy,dropshipping"],
  ["lager,warehouse,lagerhantering", "Ongoing WMS,ShipBob,Shurgard,Systembolaget,Pelican Self Storage"],
  ["påsar,bubbelpåsar,varuprover,zip-påsar", "Rajapack,Packhelp,noissue,Boxon,Clas Ohlson"],
  ["returportal,returns portal", "Loop Returns,AfterShip,Happy Returns,Narvar"],
  ["chargeback,chargebacks,fraud,bedrägeri", "Stripe,Klarna,PayPal,Adyen"],
  ["oss,moms eu,vat oss", "Skatteverket"],
  ["nda,köpvillkor,sekretessavtal,avtalsmall,contract template", "Lexly,Miramis (Pocketlaw),Scrive,Trygg E-handel"],
  ["bokslut", "Fortnox,Bokio,Spiris,Hogia,Wint,Aspia"],
  ["deklaration,deklarera,tax return", "Skatteverket,Ludvig & Co,Fortnox,Bokio,Aspia"],
  ["arbetsplats", "WeWork,Convendum,United Spaces,Epicenter,No18,Regus,Helio"],
  ["telefonsvarare,voicemail", "Telavox,Dstny,Soluno,Telia"],
  ["virtuell adress,virtual address", "Regus,Convendum,WeWork"],
  ["intranät,intranet", "Microsoft 365,Notion,Confluence,Slack"],
  ["ordbehandlare,word processor", "Microsoft 365,Google Docs"],
  ["kalkylblad,spreadsheet,kalkylark", "Microsoft Excel,Google Sheets,Airtable,Microsoft 365,MobiOffice"],
  ["konvertera fil,convert file,konvertera pdf", "iLovePDF,Smallpdf,CloudConvert,HandBrake,Documents by Readdle"],
  ["faq,kunskapsbas,knowledge base,help center", "Notion,GitBook,Zendesk,Intercom"],
  ["accessibility,tillgänglighet,wcag", "accessiBe,UserWay,Siteimprove"],
  ["eventlokal", "No18,Convendum,Peerspace,United Spaces"],
  ["serverhall,datacenter", "Bahnhof,Glesys"],
  ["techmässa,tech conference", "Techarena,Slush,Web Summit,Stockholmsmässan"],
  ["developer tools,developer tool,dev tools", "GitHub,JetBrains,Docker,Postman,utvecklarverktyg"],
  ["framer motion", "Framer"],
  ["comet ml,neptune.ai,experiment tracking", "Weights & Biases"],
  ["google trends", "Google Trends,Google Analytics,Google Ads"],
  ["google business profile,google my business", "Google Business Profile,Google Workspace,Google Ads"],
  ["react,reactjs", "Untitled UI,Storybook"],
  ["skämtsamtal,prank call,busringning", "JuasApp"],
  // Short names and old names
  ["next", "Next"],
  ["loppia", "Loopia"],
  ["resia", "Ticket,Ving,resebyrå"],
  ["triumph", "Triumph,underkläder"],
  ["kaffe abonnemang,kaffeprenumeration", "Nespresso,kaffeprenumeration"],
  ["libre", "FreeStyle Libre"],
  ["railways", "Railway"],
  ["dagbladet", "Svenska Dagbladet"],
  ["home connect", "Bosch,Siemens,Elgiganten"],
  ["apple.com/bill", "Apple,iCloud+,Apple Music"],
  ["lunds taxi,taxi lund,taxi 97", "Taxi Skåne,taxi"],
];

/** Words that say where or which kind, not who: "Subway Lund", "KFC Sverige", "Mitt Apollo". Skipped when they are in the way. */
const towns = new Set((
  "stockholm,göteborg,goteborg,gothenburg,malmö,malmo,uppsala,lund,umeå,umea,luleå,lulea,örebro,orebro,västerås,vasteras,linköping,"
  + "linkoping,norrköping,norrkoping,helsingborg,jönköping,jonkoping,gävle,gavle,borås,boras,södertälje,sodertalje,karlstad,växjö,vaxjo,"
  + "halmstad,sundsvall,östersund,ostersund,kalmar,falun,skellefteå,skelleftea,kristianstad,solna,nacka,täby,taby,kista,visby,kiruna"
).split(","));
const extras = new Set([...towns, ...(
  "möllan,mollan,sverige,sweden,swedish,svenska,se,nu,com,www,app,appen,premium,plus,pro,privat,business,biz,företag,foretag,student,meny,butik,shop,ab,inc,"
  + "mitt,min,mina,my,nya,new,the,for,by,and,och,i,in,på,pa,nära,nara,near,mig,me,köp,kop,buy,rea,sale,abonnemang,betalning,betalningar,"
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

export function createCatalogue(entries: Entry[]) {
  const rows = new Map<string, { name: string; category: Category; words: string }>();
  for (const [id, name, category, , words] of entries) {
    const first = rows.get(id);
    if (first) first.words += `,${words}`;
    else rows.set(id, { name, category, words });
  }

  const position = new Map(popular.map((id, i) => [id, i]));
  const place = (id: string) => position.get(id) ?? popular.length;
  const sorted = [...rows].sort(([a], [b]) => place(a) - place(b)); // stable, so files keep their order

  /** The searchable text of every company, with or without å, ä and ö. */
  function createIndex(spell: (text: string) => string) {
    const spellings = (text: string) => [...new Set([spell(text), spell(text).replaceAll(" ", "")])].filter(Boolean);
    const terms = sorted.map(([, { words }]) => words.split(",").flatMap(spellings));
    const uses = new Map<string, number>();
    const having = new Map<string, number[]>();
    terms.forEach((list, rank) => {
      for (const word of new Set(list.map(stem))) uses.set(word, (uses.get(word) ?? 0) + 1);
      for (const term of new Set(list)) having.get(term)?.push(rank) ?? having.set(term, [rank]);
    });

    const named = new Map<string, number>();
    sorted.forEach(([id], rank) => named.set(id, rank));
    sorted.forEach(([, { name }], rank) => { if (!named.has(spell(name))) named.set(spell(name), rank); });
    const guided = new Map<string, Map<number, number>>(); // search -> company -> its place among the answers
    const rooted = new Map<string, Map<number, number>>(); // the same, by the stem of the search
    const learned = new Map<number, string[]>(); // the searches a company answers
    for (const [searches, answers] of guides) {
      const ranks = new Set(answers.split(",").flatMap((answer) => named.get(spell(answer)) ?? having.get(spell(answer)) ?? []));
      const order = new Map([...ranks].map((rank, i) => [rank, i]));
      const keys = [...new Set(searches.split(",").flatMap(spellings))];
      for (const key of keys) if (!guided.has(key)) guided.set(key, order);
      for (const root of keys.map(stem)) if (root.length > 3 && !rooted.has(root)) rooted.set(root, order);
      for (const rank of ranks) learned.set(rank, [...(learned.get(rank) ?? []), ...keys]);
    }

    const index = sorted.map(([, { name, category }], rank) => {
      const own = terms[rank]!.filter((term) => uses.get(stem(term))! < COMMON);
      const meanings = [
        ...terms[rank]!.filter((term) => uses.get(stem(term))! >= COMMON),
        ...(learned.get(rank) ?? []),
        ...(categoryWords[category]?.split(",").map(spell) ?? []),
      ];
      return { name: joined(spellings(name)), inside: `${spell(name)} `, alias: joined(own), meaning: joined(meanings), stems: joined([...new Set(meanings.map(stem))]), own };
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
      const known = position.has(services[rank]!.id);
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
  function direct(query: string): Tiers {
    if (!/[åäö]/i.test(query.normalize("NFC"))) return match(query, simple);
    const exact = match(query, (accented ??= createIndex(swedish)));
    const loose = match(query, simple);
    const enough = good(exact).length >= FEW;
    return exact.map((list, i) => [...list, ...(enough && i !== TIERS.name && i !== TIERS.alias ? [] : loose[i]!)]);
  }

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
    const tiers = direct(text);
    if (!compact(text)) return tiers;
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
    const wanted = (s: Service) => kinds.includes(s.category);
    return tiersOf(query).flatMap((list) => [...list.filter(wanted), ...list.filter((s) => !wanted(s))]);
  }

  /** How many hits start with what was typed or mean it; letters inside a name and guesses do not count. */
  const countGoodHits = (query: string) => good(tiersOf(query)).length;

  return { services, byId, search, countGoodHits };
}

const files = import.meta.glob<Entry[]>(["./catalogue/*.ts", "!./catalogue/*.test.ts"], { eager: true, import: "default" });
// Every file has its most used companies first, so the first of each file come before the second of each.
const areas = Object.values(files);
const longest = Math.max(...areas.map((area) => area.length));
const catalogue = createCatalogue(Array.from({ length: longest }, (_, i) => areas.flatMap((area) => area.slice(i, i + 1))).flat());

/** Every company, most popular first. */
export const services = catalogue.services;

/** Finds companies by name, alias or meaning. An empty search gives all. `kinds` go first among equally good hits. */
export const searchServices = catalogue.search;
export const countGoodHits = catalogue.countGoodHits;

// Companies outside the catalogue, found in the App Store. Their ids are "app:<number>".
const live = new Map<string, Service>();

export const serviceById = (id: string | null): Service | undefined =>
  id ? catalogue.byId.get(id) ?? live.get(id) : undefined;

type Brand = Pick<Service, "id" | "name" | "category">;

/** Makes a company from the live search known to `serviceById`, also when it comes from a saved cost. */
export function rememberBrand({ id, name, category }: Brand): Service {
  const known = live.get(id);
  if (known) return known;
  const service = { id, name, category, aliases: [], rank: Infinity };
  live.set(id, service);
  return service;
}

/** The catalogue's own entry for an app called "Foodora" or "Foodora Sverige". */
function inCatalogue(name: string): Service | undefined {
  const wanted = compact(name.replace(/\s+(app|se|sverige|sweden)$/i, ""));
  return catalogue.search(name.replace(/\s+(app|se|sverige|sweden)$/i, ""))
    .find((s) => [s.name, ...s.aliases].some((other) => compact(other) === wanted));
}

const PAUSE_MS = 60_000;
const answers = new Map<string, Promise<Service[]>>();
let pausedUntil = 0;

/** Asks our server about companies the catalogue does not have. Offline or limited gives no results, never an error. */
export function searchBrands(query: string): Promise<Service[]> {
  const q = query.trim().replace(/\s+/g, " ").toLowerCase();
  // People also write their own names here: those with an address or a long number stay on the device.
  if (q.length < 3 || q.length > 40 || /@|\d{5}/.test(q) || Date.now() < pausedUntil) return Promise.resolve([]);
  let answer = answers.get(q);
  if (!answer) {
    answer = api.get<{ brands: Brand[] }>(`/api/brands?q=${encodeURIComponent(q)}`).then(
      ({ brands }) => [...new Set(brands.map((brand) => inCatalogue(brand.name) ?? rememberBrand(brand)))],
      () => {
        answers.delete(q);
        pausedUntil = Date.now() + PAUSE_MS;
        return [];
      },
    );
    answers.set(q, answer);
  }
  return answer;
}
