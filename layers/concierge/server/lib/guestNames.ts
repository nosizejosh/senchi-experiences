/**
 * Takes the names a guest types out of their words before the model or the
 * kept conversation has them (#1201, D239, D523). No list has every name, so
 * it looks two ways: names we know, wherever they stand, and whatever stands
 * where a name does ("my name is …", "my wife …", "Mr …", "Regards, …"). One
 * it doesn't know, in a place it doesn't know, is missed: the notice says so.
 * Places, days, food and what we sell stay, or the answer would be to another
 * question. This file imports nothing, so the blind model test runs it as it is,
 * and it is the server's alone: the list never loads with a page.
 * tests/unit/concierge/names.test.ts
 */
const set = (lines: string[]) => new Set(lines.flatMap(l => l.split(' ')))

/** Names that are no other word, whatever the capitals: phones leave them out */
const CLEAR = set([
  'kwame kwabena kobina kwaku kweku kwakwu yaw yao yawson kofi kofie kwasi kwesi akwasi kojo kwadjo jojo ebo kobby kwamena fiifi',
  'ama akua ekua yaa yaaba afua efua afia adwoa adjoa ajoa abena abenaa araba akosua akosia esi esinam akos abla akuvi afi yawa dzifa mawuli mawuena mawunyo selorm selasi elikem elikplim edem eyram sena senanu delali makafui kafui worlanyo enyonam sitsofe',
  'naa naana nii ofoe teiko tetteh tettey korkor dede narh nartey narki larkai lartey lamptey laryea ayikai ayorkor',
  'mensah owusu osei boateng agyeman agyemang amoah ansah antwi ofori opoku sarpong quaye quaynor appiah addo adjei agyei acheampong acquah aidoo akoto akuffo amankwah ampofo amponsah anim annan anokye arthur asare asiedu atta awuah baah badu bediako bonsu danquah darko debrah donkor dwamena essien fosu frimpong gyamfi gyasi kumi kusi kyei larbi manu nketiah nkansah nkrumah ntim nyarko obeng oduro odoom oppong osafo otoo poku quansah quartey quarshie asamoah kwadwo kingsley sakyi sarkodie takyi tawiah twum twumasi wiredu yeboah ayensu ayisi abban abbey afriyie afrifa aggrey akomea akufo amissah ankomah ankrah baidoo baffour blankson bortey dadzie dankwah dogbe agbeko agbenyega amegashie ametepe fiagbe fiadzomor gbedemah kpodo kumah nutsugah sowah abubakari alhassan fuseini issahaku mahama yakubu iddrisu dramani seidu sulemana mumuni haruna',
  'serwaa maame kukua kuukua seyram elorm nhyira nhyiraba boafo kwakye konadu pokuaa pokua asantewaa adomako dufie sedinam sefakor edinam xorlali dela kwashie ayeley naakuor densua ofosua birago frema nkunim',
  'chidi chinedu chioma chinwe chiamaka emeka ngozi nneka obinna ifeoma ikenna uche amaka adaeze kelechi nnamdi okafor okonkwo okoro eze nwosu adebayo adeola adewale ayodele babatunde bukola femi folake funke gbenga kehinde olu oluwaseun olumide seun sola taiwo temitope tolu tunde yemi yetunde wale zainab halima hauwa',
  'wanjiku wambui njeri otieno achieng odhiambo kamau mwangi juma thabo sipho nomsa lerato thandi zanele',
  'aaliyah aaron abigail abraham adam adrian agnes ahmed aisha aishah alan albert alberta alejandro alex alexander alexandra alexis alfred alice alicia alison amanda amelia amina aminata amy andrea andrew andrews angela angelina anita anna annabel anne annette anthony antonio anwar ashley augustina augustine barbara beatrice belinda benedicta benjamin bernard bernice bernadette beth bethany betty beverley brenda brian bridget britney bruce caleb cameron camille carlos carol caroline catherine cathy cecilia cedric charles chloe christabel christiana christina christine christopher cindy claire clara claudia clement clifford colin connor constance cynthia cyril damian daniel daniela danielle david deborah debbie delphine denise dennis derek desmond diana diane dominic dominique donald doreen doris dorcas dorothy douglas ebenezer edith edmund eduardo edward edwin elaine eleanor elena eli elijah elisha elizabeth ella ellen ellie elsie emily emma emmanuel emmanuella enoch eric erica ernestina esther ethan eugene eugenia eunice evans evelyn ezekiel fatima fatimah fatou felicia felicity felix ferdinand fiona francesca francis francisca frederick freda gabriel gabriella geoffrey georgina gerald geraldine gertrude gideon gifty gilbert gladys gloria godfred godfrey godwin gordon graham gregory hannah harold harriet hassan hayley helen helena henrietta henry hilda hillary howard ibrahim ike imran ines irene isaac isabel isabella isabelle isaiah ishmael ismail jacinta jackie jackson jacob jacqueline jacques jake james jamie jane janet janice jason javier jeanette jeffrey jemima jenna jennifer jenny jeremiah jeremy jerome jessica jessie joan joana joanna joanne joel johanna john johnson johnny jonah jonas jonathan joseph josephine josh joshua josiah juan judith julia julian juliana julie juliet julius justin justina karen karim kate katherine kathleen kathryn katie keisha keith kelly kelvin kenneth kenny kevin khadija kimberly kirsten kristen kristina laura lauren lawrence lawrencia leah leila leonard leticia lewis liam linda lisa logan louis louisa louise lucas lucia lucy luis luke lydia mabel madeleine magdalene malik mandy marcus margaret maria mariam marian marianne marie marilyn mario marion marjorie martha martin martina marvin mary maryam matilda matthew maureen maurice mavis maxwell megan melanie melissa michael michaela michelle miguel mildred mohammed mohamed mohammad muhammad monica morgan moses musa mustapha nadia nancy naomi natalie natasha nathan nathaniel nathalie nelson nicholas nicola nicole nigel nikita noah nora norman obed oliver olivia omar oscar osman pamela patricia patrick paula pauline pedro percy peter philip phillip philippa phoebe phyllis priscilla priya rachael rachel rahul ralph raphael raymond rebecca regina reginald rhoda ricardo richard richmond robert roberta roderick rodney roger roland ronald rosalind rosaline rosemond roxanne rukaya rupert russell ruth ryan sabina sabrina sadia salma samantha samira samson samuel sandra sara sarah scott sean sebastian selina seraphina seth shannon sharon sheila shirley silas simon simone solomon sonia sophia sophie stacey stanley stella stephanie stephen steven stewart stuart susan susanna susannah suzanne sylvester sylvia tamara tanya tara teresa thelma theodora theodore theophilus theresa thomas tiffany timothy tina tracy travis trevor ursula victoria valentina valerie vanessa vera veronica victor vida vincent vincentia vivian vivien walter wayne wendy wilfred wilhelmina william williams winifred xavier yolanda yusif yusuf yvette yvonne zachary zoe smith jones taylor wilson davies evans thompson robinson'
])

/** Names that are other words in small letters, or too short to be sure of: with a capital, a name */
const CAPITAL = set([
  'mike rosemary jasmine benedict noel abu ali amir andy anil annie arjun ato aba baba ben bella becky bob bobby brad carl chris clive craig dan danny dave dean deepa della diego dina don donna doug duncan elvis erin ernest fred frank freddie gary george gina glen greg gus hans harry hugh hugo ian ida ivan ivy jan jay jean jeff jerry jess jill jim jimmy joe johan jon jorge jose juma kai karl kay ken kim kurt lara larry lee len lena leo leon leroy liz lola lily lou luca mabel mae mark marc marco matt maud maya meera megha mia mick milly mimi mina mo molly nana nat neil neha nick nicky nii nina nate olga owen pam pat patty paul pete phil rafael raj ravi ray reggie rita rob robbie robin ron rosa rosie ross roy sally sam sandeep sanjay santiago sid sofia steve sue suzy ted teddy terry tim tobi toby tom tommy tony trish una vic vikram wanda wes yara zac zane zara',
  'obi grace mercy blessing comfort patience charity prince princess joy faith hope gloria rose precious victor',
  'adu agyapong boadu boakye gyan kuffour kuma nti tei teye abdul abdulai awudu braimah'
])

/** What stands where a name might and isn't one: after "I'm", "my friend", "Mr" and the rest */
const NOT_A_NAME = set([
  'a an the and or but so if of on at in to by with for from as is are was were be been am not no yes ok okay please pls thanks thank hi hello hey dear good morning afternoon evening night sorry sure',
  'too so signed',
  'i im me my mine we us our you your he she it its they them his her their this that these those there here who what when where which why how',
  'can could will would shall should may might must do does did have has had get got go going gone come coming want wants wanted need needs like likes love loves loved think hope hoping',
  'looking planning trying thinking asking calling writing travelling traveling flying staying arriving leaving visiting bringing celebrating getting turning interested available happy excited free single married engaged pregnant vegan vegetarian muslim christian catholic allergic alone new also just only still now then very really all both another else maybe about around after before back later soon again asap when whenever',
  'ghana ghanaian nigerian british american german french dutch indian chinese canadian african europe african-american uk usa us london lagos abuja germany france america canada',
  'accra tema kumasi ho ada osu legon madina aburi akosombo atimpoku senchi akuse kpong kpandu hohoe wli amedzofe keta aflao takoradi sekondi cape coast elmina kakum kwahu mpraeso koforidua somanya dodowa afienya shai hills prampram ningo sogakope akwamufie adomi volta lake river dodi afrikiko mole tamale nzulezu labadi labone cantonments airport kotoka spintex east west north south central greater region',
  'monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun january february march april june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec today tonight tomorrow yesterday weekend week month year midweek noon midnight',
  'christmas xmas easter valentine valentines eid ramadan independence homowo odwira new-year mothers fathers boxing',
  'birthday anniversary graduation honeymoon wedding funeral hen stag baby shower party trip trips day days nights holiday break getaway date proposal surprise retreat outing picnic romantic quiet',
  'boat cruise kayak kayaking hike hiking walk gorge lunch dinner breakfast brunch food jollof waakye tilapia banku fufu kelewele drinks wine cocktail cocktails massage spa pool music dj cake flowers setup decor photographer photo photos car cars bus minibus driver transfer pickup drone jet ski fishing swimming quad bikes riverside island garden flat flats room rooms house villa stay hotel',
  'coeliac celiac gluten dairy lactose nut nuts diabetic asthmatic autistic pescatarian kosher halal jewish hindu sikh buddhist wheelchair disabled deaf blind epileptic hungry thirsty ready flexible urgent amazing lovely great nice perfect based bound sick ill tired excited worried nervous retired elderly tall afraid scared expecting able unable free-from',
  'up off out upon back away early planned usual discussed many much possible adults again raining cold hot sunny far near close open closed cheap expensive free full busy',
  'tell remind invite add meet include ask let give send put make show remove change swap move keep drop bring take pick seat',
  'book booking price total deposit budget cost pay paid payment cedis momo whatsapp google uber bolt wifi airbnb instagram facebook tiktok claude ai bot app site team company staff group everyone someone anyone somebody anybody person people guest guests friend friends family wife husband partner fiance fiancee girlfriend boyfriend mum mom mother dad father sister brother son daughter cousin aunt auntie aunty uncle niece nephew boss colleague colleagues neighbour grandma grandmother grandpa grandfather parents kids children boys girls ladies men women twin twins mate best',
  'one two three four five six seven eight nine ten eleven twelve twenty first second third last next',
  'mr mrs ms miss dr prof professor rev reverend pastor madam sir chief hon removed name number email code'
])

/** Places called after a person, in whatever letters: taken out of the way before any name is looked for */
const PLACES = /\b(?:(?:dr\.? )?(?:kwame )?nkrumah (?:circle|mausoleum|memorial(?: park)?|park|interchange|avenue|ave)|tetteh[- ]quarshie(?: (?:interchange|circle|roundabout))?|kofi annan (?:centre|center|international[\w ]*)|ako[- ]adjei(?: interchange)?|nii boi(?: town)?|obetsebi[- ]lamptey(?: circle| interchange)?|mensah guinea|awoshie|danquah circle|ashongman|yaa asantewaa museum|bloody mary|mercy centre|lake victoria|st\.? louis)\b/giu
/** With a capital just after a name, these make it a place: "Alisa Hotel", "Tetteh Quarshie Interchange" */
const PLACE_NOUN = /^(?:hotel|lodge|resort|beach|park|gardens?|falls|hills?|mountain|road|street|avenue|circle|roundabout|interchange|junction|school|university|college|church|cathedral|hospital|hall|village|island|bridge|mall|market|restaurant|kitchen|grill|bar|spot|café|cafe|lounge|airport|castle|fort|memorial|mausoleum|museum|stadium|centre|center|world|foundation|town|city|river|lake)$/i

const LEAD = String.raw`(?:my|our|the|his|her|their|\p{L}+'s) names?(?:'s| is| are)|(?<!(?:hotel|lodge|resort|place|restaurant|beach|boat|cruise|spot|town|village|trip|event|it|that|this|they) )(?:is|are|am|i'm) (?:called|named)|(?:booked|book(?:ing)?|reserved|reservation|table|under|name) (?:as|under|in the name of)|surname(?: is)?|first name(?: is)?|guests?\s*:|names?(?: on the \p{L}+)?\s*[:=]|name'?s?\s*:|call me|they call me|i go by`
const SOFT = String.raw`i'?m|i am|this is|it'?s|it is|happy birthday|happy anniversary|congratulations|congrats|proposing to|propose to|speak to|talk to|ask for|(?:birthday |bride|groom|celebrant|guest of honou?r)[\p{L} ]{0,8} is`
const KIN = String.raw`(?:(?:my|our|his|her|their|the) (?:\p{L}+ )?(?:wife|husband|spouse|partner|fianc[eé]e?|girlfriend|boyfriend|friends?|bestie|mum|mom|mother|dad|father|parents|sisters?|brothers?|sons?|daughters?|kids?|child|children|baby|cousins?|aunt(?:ie|y)?|uncle|nieces?|nephews?|in-laws?|grand(?:ma|pa|mother|father|son|daughter)|boss|manager|colleagues?|assistant|neighbour|driver|pastor|bride|groom|celebrant|twins?))(?:'s)?(?:,| name is| name's|(?: is| are)?(?: called| named)?)`
const TITLE = String.raw`mr|mrs|ms|miss|mx|dr|prof|professor|rev|reverend|pastor|madam|chief|hon|uncle|auntie|aunty|sir|lady`
const SIGN = String.raw`signed|thanks|thank you|many thanks|regards|kind regards|best regards|best wishes|best|cheers|yours|sincerely|yours sincerely`
const before = (words: string) => new RegExp(String.raw`(?:^|[^\p{L}])(?:${words})[\s,(:]*$`, 'iu')
const AFTER_LEAD = before(LEAD), AFTER_SOFT = before(SOFT), AFTER_KIN = before(KIN), AFTER_TITLE = new RegExp(String.raw`(?:^|[^\p{L}])(?:${TITLE})\.?\s*$`, 'iu')
const AFTER_SIGN = new RegExp(String.raw`(?:(?:^|[^\p{L}])(?:${SIGN})[\s,.!:-]*|[\n.!?]\s*[-–—~]+\s*)$`, 'iu')
const NATION = /(?:ian|ish|ese|ean)$/i
/** "I'm", "we'd": never a name, where O'Brien is */
const SHORT = /'(?:m|re|ve|ll|d|t)$/i
/** What only a person has: "Xanthe's 40th", "Xanthe's birthday" */
const THEIR_DAY = /^ (?:\d|birthday|bday|anniversary|wedding|graduation|funeral|party|hen|stag|baby|surprise|family|friends?|wife|husband|mum|mom|dad)/i
/** Ama and me, Xanthe and I: a person, whoever they are */
const AND_ME = /^(?: and| &|,) (?:i|me|myself)(?!['\p{L}])/iu
/** "Seyram here", "Boafo is my name", "the Boafo family" */
const SAYS_SO = /^(?: here(?![\p{L}'])| is (?:my|the|our) name| family(?!\p{L})| speaking)/iu
/** "Mark it as a surprise", "Rob the bank": a verb, not Mark */
const DOES = /^(?: it| the| this| that| them| my| our| a| as)(?!\p{L})/iu

interface Word { text: string, /** Without 's */ core: string, low: string, from: number, to: number, capital: boolean }

/** The guest's words with each name as "[name removed]", and whether any was */
export function scrubNames(input: string): { text: string, removed: boolean } {
  const text = input.replace(/’/g, '\'')
  const kept = [...text.matchAll(PLACES)].map(m => [m.index, m.index + m[0].length] as const)
  const words: Word[] = [...text.matchAll(/[\p{L}\p{M}]+(?:['-][\p{L}\p{M}]+)*/gu)].map((m) => {
    const core = m[0].replace(/'s$/i, '')
    return { text: m[0], core, low: core.toLowerCase().replaceAll('ɛ', 'e').replaceAll('ɔ', 'o'), from: m.index, to: m.index + core.length, capital: /^\p{Lu}/u.test(core) }
  })
  // All in capitals says nothing about which words are names
  const shouting = !/\p{Ll}/u.test(text)
  const capital = (w: Word) => w.capital && !shouting
  const gap = (a: Word, b: Word) => text.slice(a.from + a.text.length, b.from)
  const place = (i: number) => !!words[i + 1] && words[i + 1]!.capital && PLACE_NOUN.test(words[i + 1]!.core) && /^ $/.test(gap(words[i]!, words[i + 1]!))
  /** Part of a place's name: this word, or the one or two after it, come before a place's noun */
  const ofPlace = (i: number) => [0, 1, 2].some(n => words.slice(i, i + n + 1).length === n + 1 && words.slice(i, i + n + 1).every(w => w.capital) && place(i + n))
  const sure = (w: Word) => CLEAR.has(w.low) || w.low.split('-').some(p => CLEAR.has(p)) || (w.capital && w.low.split('-').some(p => CAPITAL.has(p)) && !DOES.test(text.slice(w.from + w.text.length)))
  const couldBe = (w: Word) => capital(w) && !inPlace(w) && !NOT_A_NAME.has(w.low) && !SHORT.test(w.text) && !PLACE_NOUN.test(w.core)
  const inPlace = (w: Word) => kept.some(([a, b]) => w.from >= a && w.from < b)
  const gone = words.map(() => false)
  /** Said to be a name by what comes before it, so the word after it is likely the rest of it */
  const led = words.map(() => false)

  words.forEach((w, i) => {
    if (ofPlace(i) || inPlace(w)) return
    const said = text.slice(0, w.from)
    const unknown = couldBe(w) && !NATION.test(w.core)
    led[i] = (AFTER_LEAD.test(said) || (AFTER_SOFT.test(said) && sure(w))) && !NOT_A_NAME.has(w.low)
    gone[i] = sure(w) || led[i]!
      || ((AFTER_SOFT.test(said) || AFTER_KIN.test(said)) && unknown)
      || (unknown && (AND_ME.test(text.slice(w.from + w.text.length)) || SAYS_SO.test(text.slice(w.from + w.text.length)) || (w.text !== w.core && THEIR_DAY.test(text.slice(w.from + w.text.length)))))
      || (AFTER_TITLE.test(said) && couldBe(w))
      || (AFTER_SIGN.test(said) && couldBe(w) && words.length - i <= 3)
  })
  // The rest of a name beside one ("Xanthe Mensah", "Ama K. Darling"), and the others it is listed with ("Ama, Xanthe and Zed")
  const BESIDE = /^(?: |\. ?)$/, LISTED = /^(?:, | & )$/
  const follows = (i: number, before: number): boolean => !!(words[before] && gone[before] && couldBe(words[i]!) && !ofPlace(i))
  for (let i = 1; i < words.length; i++) {
    if (gone[i]) continue
    const g = gap(words[i - 1]!, words[i]!)
    // "my name is dzidzor agbemafle": on a phone the surname has no capital either
    if (g === ' ' && led[i - 1] && words[i - 1]!.text === words[i - 1]!.core && !NOT_A_NAME.has(words[i]!.low) && !SHORT.test(words[i]!.text) && !inPlace(words[i]!) && !/(?:ing|ed|s)$/.test(words[i]!.low)) {
      gone[i] = true
      continue
    }
    const listGoesOn = words[i + 1]?.low === 'and' || (!!words[i + 1] && LISTED.test(gap(words[i]!, words[i + 1]!)))
    gone[i] = (BESIDE.test(g) && words[i - 1]!.text === words[i - 1]!.core && follows(i, i - 1))
      || (g === ' & ' && follows(i, i - 1)) || (g === ', ' && listGoesOn && follows(i, i - 1))
      || (words[i - 1]!.low === 'and' && follows(i, i - 2))
  }
  for (let i = words.length - 2; i >= 0; i--) {
    if (gone[i]) continue
    const g = gap(words[i]!, words[i + 1]!)
    // Before a comma it may be a town: "from Lapaz, Kofi and I"
    const opens = i === 0 || ['for', 'with', 'me', 'us', 'and'].includes(words[i - 1]!.low)
    gone[i] = ((BESIDE.test(g) || g === ' & ' || (g === ', ' && opens)) && follows(i, i + 1)) || (words[i + 1]!.low === 'and' && follows(i, i + 2))
  }

  let out = ''
  let at = 0
  words.forEach((w, i) => {
    if (!gone[i]) return
    const joins = i > 0 && gone[i - 1] && /^(?: |\. ?)$/.test(gap(words[i - 1]!, w)) && words[i - 1]!.text === words[i - 1]!.core
    if (!joins) out += `${text.slice(at, w.from)}[name removed]`
    at = w.to
  })
  return gone.some(Boolean) ? { text: out + text.slice(at), removed: true } : { text: input, removed: false }
}
