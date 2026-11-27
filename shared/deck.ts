// An original starter deck. Each pack lists four word pools, easiest first
// (one per WORD_COLORS entry), plus categories. Card i takes the i-th word
// from each pool, so no word repeats within a pack.
import type { Card } from "./types";

interface PackSource {
  id: string;
  name: string;
  tiers: [string[], string[], string[], string[]];
  categories: string[];
}

const GENERAL: PackSource = {
  id: "general",
  name: "General",
  tiers: [
    ["love", "baby", "heart", "night", "home", "rain", "sun", "dance", "fire", "light", "eyes", "dream",
      "girl", "boy", "time", "world", "moon", "road", "blue", "kiss", "star", "sky", "sea", "cry", "fly",
      "free", "hand", "smile", "run", "sweet", "money", "gold", "wild", "morning", "summer", "tonight",
      "angel", "heaven", "friend", "rose", "crazy", "forever", "young", "beautiful", "car", "train",
      "phone", "party", "rock", "sing", "song", "hold", "together", "alone", "ocean", "best", "happy",
      "tears", "life", "soul", "walk", "bed", "fall", "rich", "shine", "wind", "town", "street", "door",
      "water", "hey", "kids"],
    ["Monday", "dollar", "doctor", "mountain", "yellow", "diamond", "birthday", "highway", "radio",
      "letter", "Sunday", "garden", "airplane", "coffee", "jungle", "hotel", "kitchen", "window", "thunder",
      "candle", "winter", "lady", "soldier", "teacher", "pocket", "bridge", "island", "horse", "Friday",
      "tiger", "picture", "ticket", "daddy", "mama", "cowboy", "penny", "wedding", "castle", "paradise",
      "sugar", "honey", "butterfly", "rainbow", "shadow", "twenty", "hundred", "Texas", "California",
      "New York", "Georgia", "lucky", "purple", "silver", "stranger", "neighbor", "promise", "secret",
      "magic", "rocket", "pretty", "lonely", "lover", "ghost", "queen", "king", "fever", "machine",
      "freedom", "holiday", "weekend", "school", "valley"],
    ["umbrella", "lemonade", "cinnamon", "bicycle", "volcano", "Tuesday", "pineapple", "peaches", "banana",
      "cherry", "chocolate", "telephone", "hurricane", "carousel", "ladder", "monkey", "elephant", "football",
      "baseball", "Mississippi", "Tennessee", "Kentucky", "Chicago", "London", "Paris", "Mexico", "Alabama",
      "Memphis", "basement", "blanket", "bubble", "Cadillac", "camera", "circus", "diary", "engine",
      "feather", "fountain", "giant", "guitar", "hammer", "jacket", "jukebox", "lighthouse", "lollipop",
      "lottery", "mirror", "necklace", "orange", "parachute", "perfume", "pillow", "pirate", "postcard",
      "puzzle", "raincoat", "robot", "sailor", "satellite", "scissors", "skeleton", "spider", "stereo",
      "subway", "suitcase", "sweater", "tornado", "tractor", "trumpet", "tuxedo", "velvet", "violin"],
    ["accordion", "algebra", "avocado", "broccoli", "calendar", "cucumber", "dinosaur", "encyclopedia",
      "escalator", "forklift", "helicopter", "igloo", "kangaroo", "lasagna", "marshmallow", "microphone",
      "mustache", "noodle", "octopus", "origami", "pancake", "pelican", "porcupine", "quarterback", "raccoon",
      "refrigerator", "saxophone", "skateboard", "spaghetti", "submarine", "tambourine", "tangerine",
      "toaster", "tortilla", "trampoline", "tuba", "unicorn", "vacuum", "walrus", "waffle", "xylophone",
      "yo-yo", "zebra", "asteroid", "binoculars", "burrito", "cactus", "calculator", "chandelier", "coconut",
      "dandelion", "dolphin", "eyebrow", "flamingo", "giraffe", "hamburger", "harmonica", "jellybean",
      "kayak", "ketchup", "lobster", "mailbox", "meatloaf", "mosquito", "nickel", "ostrich", "paperclip",
      "popcorn", "pretzel", "pumpkin", "scarecrow", "sunflower"],
  ],
  categories: [
    "Songs about the weather", "Songs that name a city", "Songs with a number in them",
    "Songs about cars or driving", "Songs that mention a color", "Songs about animals",
    "Songs with a girl's name", "Songs with a boy's name", "Songs about food or drink",
    "Songs about dancing", "Songs about money", "Songs about the ocean or the beach", "Songs about trains",
    "Songs about the night sky", "Songs about time or clocks", "Songs that mention a day of the week",
    "Songs about home", "Songs about school", "Songs about friendship", "Songs about a broken heart",
    "Songs about summer", "Songs about traveling", "Songs that mention a body part",
    "Songs about fire or heat", "Songs about flowers", "Songs about rain", "Songs that name a state",
    "Songs from a movie", "Songs about phones or letters", "Songs about birds",
    "Songs about sleeping or dreaming", "Songs about growing up", "Songs about running away",
    "Songs about the moon", "Songs about kings or queens", "Songs about rock and roll",
    "Songs about mothers", "Songs about fathers", "Songs about the sun", "Songs about magic",
  ],
};

const HYMNS: PackSource = {
  id: "hymns",
  name: "Hymns & gospel",
  tiers: [
    ["grace", "glory", "Jesus", "Lord", "praise", "heaven", "love", "cross", "home", "peace", "joy", "light",
      "God", "king", "holy", "river", "rock", "sweet", "faith", "hope", "morning", "shine", "sing", "Savior",
      "blessed", "amen"],
    ["mercy", "throne", "crown", "Calvary", "mountain", "shepherd", "lamb", "fountain", "Zion", "Jordan",
      "chariot", "harvest", "temple", "angels", "wonderful", "precious", "glad", "fire", "shout", "garden",
      "victory", "name", "sunshine", "rain", "wings", "ocean"],
    ["hallelujah", "redeemed", "rugged", "valley", "pilgrim", "trumpet", "anchor", "Beulah", "Gilead", "balm",
      "manna", "Galilee", "Bethlehem", "Canaan", "Jericho", "lighthouse", "sparrow", "harp", "pearly", "gates",
      "golden", "steeple", "Sabbath", "fishermen", "prodigal", "storm"],
    ["everlasting", "tabernacle", "hosanna", "Emmanuel", "Gethsemane", "Pharaoh", "Moses", "Daniel", "Noah",
      "Jonah", "Abraham", "Ezekiel", "Elijah", "Joshua", "Gabriel", "Nazareth", "sanctified", "resurrection",
      "covenant", "Pentecost", "scepter", "manger", "ransomed", "jubilee", "vessel", "hymn"],
  ],
  categories: [
    "Songs about heaven", "Songs that mention water or a river", "Songs about the cross",
    "Songs with a Bible name", "Songs about singing or praise", "Songs about morning",
    "Songs about a journey home", "Songs about light", "Songs about a king", "Songs about grace or mercy",
    "Songs about angels", "Songs about peace",
  ],
};

const KIDS: PackSource = {
  id: "kids",
  name: "Kids",
  tiers: [
    ["bus", "wheels", "star", "farm", "duck", "cow", "sheep", "bear", "ball", "rain", "sun", "spider", "boat",
      "bee", "frog", "tree", "bird", "dog", "cat", "fish", "moon", "baby", "clap", "jump", "play", "school"],
    ["monkey", "rainbow", "bunny", "pig", "horse", "teapot", "bridge", "bell", "lamb", "mouse", "clock",
      "wagon", "balloon", "snowman", "pumpkin", "fire truck", "puppy", "kitten", "owl", "turtle", "lion",
      "whale", "jungle", "garden", "candy", "banana"],
    ["muffin", "dinosaur", "tummy", "toes", "shoulders", "knees", "pocket", "button", "choo-choo", "crocodile",
      "alphabet", "popcorn", "pancake", "bubble", "lullaby", "pajamas", "kangaroo", "zebra", "penguin",
      "giraffe", "octopus", "robot", "pirate", "princess", "dragon", "castle"],
    ["wiggle", "hokey", "itsy", "bingo", "teddy", "sandbox", "crayon", "lunchbox", "playground", "bathtub",
      "bedtime", "sneeze", "tickle", "giggle", "snuggle", "hiccup", "noodle", "jellyfish", "ladybug",
      "caterpillar", "acorn", "mitten", "sandcastle", "seashell", "tractor", "haystack"],
  ],
  categories: [
    "Songs about animals", "Nursery rhymes", "Songs you do motions to", "Songs about counting",
    "Songs about the alphabet", "Songs about bedtime", "Songs about the farm", "Songs about weather",
    "Songs from cartoons", "Songs about bugs", "Songs about vehicles", "Songs about food",
  ],
};

const OLDIES: PackSource = {
  id: "oldies",
  name: "Oldies",
  tiers: [
    ["baby", "love", "girl", "heart", "dance", "rock", "roll", "kiss", "boy", "night", "moon", "blue",
      "twist", "dream", "sugar", "honey", "rain", "car", "sun", "sweet", "darling", "lonely", "tears", "party",
      "town", "radio"],
    ["Saturday", "jukebox", "Cadillac", "surfin'", "beach", "soda", "diner", "hop", "shake", "shout", "doll",
      "letter", "Johnny", "Mary", "rose", "heartbreak", "teenager", "hound", "jailhouse", "bluebird", "angel",
      "penny", "river", "summertime", "motor", "chapel"],
    ["lollipop", "limbo", "locomotion", "bop", "doo-wop", "stroll", "woolly", "bully", "boogie", "mashed",
      "potato", "hanky", "malt", "blueberry", "Memphis", "Detroit", "Kansas", "Chattanooga", "tutti",
      "bandstand", "sweetheart", "valentine", "wanderer", "runaround", "Sherry", "Peggy"],
    ["sh-boom", "be-bop", "rama lama", "bang bang", "da doo", "yakety", "shimmy", "mambo", "cha-cha", "calypso",
      "sixteen", "high school", "prom", "yearbook", "drive-in", "convertible", "pinball", "milkshake",
      "crew cut", "bowling", "phonograph", "transistor", "telegram", "sideburns", "bobby socks", "hula hoop"],
  ],
  categories: [
    "Songs from the 50s", "Songs from the 60s", "Songs about a car", "Songs with nonsense words",
    "Songs about dancing", "Songs about school", "Songs with a girl's name", "Songs about the beach",
    "Songs about a broken heart", "Songs about a phone call", "Songs about rain", "Songs about Saturday night",
  ],
};

const COUNTRY: PackSource = {
  id: "country",
  name: "Country",
  tiers: [
    ["truck", "road", "home", "boots", "river", "rain", "heart", "mama", "daddy", "town", "dirt", "dog",
      "horse", "cowboy", "sun", "moon", "fire", "church", "sky", "Sunday", "Friday", "country", "girl", "boy",
      "night", "song"],
    ["Texas", "Tennessee", "Georgia", "Kentucky", "Alabama", "Carolina", "Oklahoma", "Montana", "guitar",
      "tractor", "porch", "barn", "fence", "creek", "radio", "highway", "rodeo", "saddle", "denim", "jeans",
      "hat", "farm", "field", "corn", "wheat", "gravel"],
    ["pickup", "tailgate", "bonfire", "hometown", "honky-tonk", "jukebox", "fiddle", "banjo", "Nashville",
      "Mississippi", "Louisiana", "Arkansas", "Wyoming", "Colorado", "Amarillo", "Galveston", "Abilene",
      "El Paso", "Dixie", "Appalachia", "Shenandoah", "harmonica", "lasso", "Stetson", "spurs", "Memphis"],
    ["mailbox", "screen door", "tire swing", "fishing", "catfish", "peaches", "sweet tea", "biscuits",
      "cornbread", "overalls", "cattle", "chicken", "mule", "coyote", "armadillo", "rattlesnake", "tumbleweed",
      "sawdust", "haystack", "hayride", "grandpa", "grandma", "quarter", "postcard", "prayer", "barbecue"],
  ],
  categories: [
    "Songs about trucks", "Songs that name a state", "Songs about Mama", "Songs about home",
    "Songs about a small town", "Songs about a horse", "Songs about the road", "Songs about rain",
    "Songs about Sunday", "Songs about a dog", "Songs about fishing", "Songs about Daddy",
  ],
};

const CHRISTMAS: PackSource = {
  id: "christmas",
  name: "Christmas",
  tiers: [
    ["snow", "Christmas", "bells", "tree", "star", "night", "holy", "joy", "gift", "sleigh", "Santa", "white",
      "merry", "silent", "peace", "angel", "home", "king", "baby", "love", "light", "winter", "cold", "fire",
      "candy", "toy"],
    ["reindeer", "manger", "shepherd", "jingle", "mistletoe", "stocking", "chimney", "chestnuts", "holly",
      "wreath", "ornament", "present", "carol", "Bethlehem", "snowman", "snowflake", "frosty", "cookies",
      "elves", "North Pole", "December", "Rudolph", "midnight", "wise men", "choir", "candle"],
    ["gingerbread", "eggnog", "fruitcake", "sugarplum", "nutcracker", "icicle", "toyland", "cocoa",
      "marshmallow", "sled", "skates", "sweater", "mittens", "scarf", "fireplace", "workshop", "firewood",
      "frankincense", "myrrh", "gold", "camel", "donkey", "drummer", "figgy", "pudding", "garland"],
    ["partridge", "pear tree", "turtle doves", "goose", "swans", "milking", "pipers", "lords", "leaping",
      "yuletide", "noel", "gloria", "Emmanuel", "wassail", "tinsel", "snowball", "toboggan", "poinsettia",
      "advent", "kings", "jolly", "boughs", "roasting", "glow", "dancing", "chimes"],
  ],
  categories: [
    "Christmas carols", "Songs about snow", "Songs about Santa", "Songs about the first Christmas",
    "Songs about gifts", "Songs about winter", "Songs that mention bells", "Songs about angels",
    "Songs about being home for the holidays", "Songs about a star", "Songs about Christmas food",
    "Songs about reindeer",
  ],
};

const SOURCES = [GENERAL, HYMNS, KIDS, OLDIES, COUNTRY, CHRISTMAS];

function build(src: PackSource): Card[] {
  const n = Math.min(...src.tiers.map((t) => t.length));
  const cards: Card[] = [];
  for (let i = 0; i < n; i++) {
    cards.push({
      id: `${src.id}-${i}`,
      pack: src.id,
      words: src.tiers.map((t) => t[i]),
      category: src.categories[i % src.categories.length],
    });
  }
  return cards;
}

export const PACKS = SOURCES.map((s) => ({ id: s.id, name: s.name }));
export const CARDS: Card[] = SOURCES.flatMap(build);
export const CARD_INDEX: Record<string, Card> = Object.fromEntries(CARDS.map((c) => [c.id, c]));
