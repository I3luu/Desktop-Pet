// All the knobs in one place. Change a number, save, then restart (npm start).
(function (root) {
  const CONFIG = {
    PET_NAME: 'Pip',
    // Names given to pets in the order you add them (tray: "Add another egg").
    PET_NAMES: ['Pip', 'Mochi', 'Bean', 'Nori', 'Tofu', 'Juniper', 'Pebble', 'Kiwi'],
    MAX_PETS: 6,

    // Walking on windows: pets can stand on the tops of open windows, ride them
    // when you move them, and fall off when they close or get covered.
    CLIMB_CHANCE: 0.3,     // chance a walker tries to jump up onto a nearby window
    CLIMB_HEIGHT: 260,     // highest window top (in pixels above its feet) it will try
    WALK_OFF_CHANCE: 0.3,  // chance it walks off the edge instead of turning around

    // Life cycle: Pip ages in real time (also while the app is closed).
    // `at` = age in hours when that stage starts. `scale` = size (screen pixels per sprite pixel).
    LIFE_STAGES: [
      { name: 'Egg',   at: 0,    scale: 3 },
      { name: 'Baby',  at: 0.15, scale: 3 },   // hatches after ~9 minutes
      { name: 'Kid',   at: 12,   scale: 4 },
      { name: 'Adult', at: 48,   scale: 5 },
    ],

    // ---- Evolution --------------------------------------------------------
    // When the baby becomes a kid, how you played with it picks a line:
    //   sky  (wings, flies)   if you tossed it at least KID_SKY_TOSSES times
    //   sea  (fins, swims along the taskbar) if you gave it KID_SEA_SNACKS snacks
    //        (a snack = feeding while Pip isn't hungry)
    //   land (walks) otherwise. If both are reached, the bigger one wins.
    KID_SKY_TOSSES: 6,
    KID_SEA_SNACKS: 10,

    // Each line's kid form, and its adult forms picked by care score
    // (share of life since hatching spent well fed). First match wins.
    LINES: {
      land: { kid: 'sprig',  adults: [['bloom', 0.75], ['sprout', 0.4], ['grumble', 0]] },
      sky:  { kid: 'flit',   adults: [['zephyr', 0.5], ['squall', 0]] },
      sea:  { kid: 'ripple', adults: [['tidal', 0.5], ['murk', 0]] },
    },

    // Every form
    FORMS: {
      baby:    { name: 'Baby',    plan: 'walker' },
      sprig:   { name: 'Sprig',   plan: 'walker',  head: 'kid' },
      flit:    { name: 'Flit',    plan: 'flyer',   head: 'tuft', wings: 'small',
                 colors: { body: '#9fd3f2', light: '#e3f4ff', feet: '#6aa9cf' } },
      ripple:  { name: 'Ripple',  plan: 'swimmer', head: 'finSmall', tail: 'small',
                 colors: { body: '#7fd0e0', light: '#d4f6fb' } },
      bloom:   { name: 'Bloom',   plan: 'walker',  head: 'bloom',
                 colors: { body: '#f6b3cb', light: '#fde3ec', feet: '#d9799b' } },
      sprout:  { name: 'Sprout',  plan: 'walker',  head: 'sprout' },
      grumble: { name: 'Grumble', plan: 'walker',  head: 'grumble', grumpy: true,
                 colors: { body: '#a594c4', light: '#d3c8e6', feet: '#7a6a99' } },
      zephyr:  { name: 'Zephyr',  plan: 'flyer',   head: 'crest', wings: 'big', scale: 4,
                 colors: { body: '#8ec5ff', light: '#e1f0ff', feet: '#f2b83a', wing: '#fffbe8' } },
      squall:  { name: 'Squall',  plan: 'flyer',   head: 'crest', wings: 'big', grumpy: true, scale: 4,
                 colors: { body: '#8a96a8', light: '#c5ccd6', feet: '#5d6878', wing: '#b8c0cc' } },
      tidal:   { name: 'Tidal',   plan: 'swimmer', head: 'fin', tail: 'big', scale: 4,
                 colors: { body: '#4fc3c9', light: '#c2f1f2', fin: '#2f8fb5' } },
      murk:    { name: 'Murk',    plan: 'swimmer', head: 'fin', tail: 'big', grumpy: true, scale: 4,
                 colors: { body: '#6f8f6a', light: '#a9c2a3', fin: '#4b6447' } },
    },

    // Flying and swimming (pixels per second)
    FLY_SPEED: 140,

    // Evolve / devolve / line buttons in the corner of the screen, for testing.
    // You can also toggle them from the tray menu.
    SHOW_TEST_BUTTONS: true,
    FLY_TIME: [8, 20],
    SWIM_SPEED: 75,
    HUNGRY_SWIM_SPEED: 30,

    // Hunger: fullness goes from 100 (stuffed) down to 0 (starving).
    HOURS_TO_EMPTY: 2,     // how long a full pet takes to reach 0
    HUNGRY_BELOW: 35,      // under this, the pet looks and acts hungry
    FOOD_AMOUNT: 35,       // fullness added per click
    FULL_ABOVE: 95,        // over this, the pet refuses food

    // Movement (screen pixels per second)
    WALK_SPEED: 45,
    HUNGRY_WALK_SPEED: 18,

    // How long each behaviour lasts, in seconds [min, max]
    IDLE_TIME: [2, 5],
    WALK_TIME: [2, 6],
    SIT_TIME: [4, 9],
    EAT_TIME: 1.6,
    SLEEP_TIME: [12, 30],
    LOOK_TIME: 2.4,
    YAWN_TIME: 1.8,

    // Chance (0 to 1) that sitting turns into a nap
    NAP_CHANCE: 0.45,

    // What Pip picks to do next (bigger number = more often)
    MOOD_WEIGHTS: { walk: 35, idle: 15, look: 12, hop: 14, sit: 14, yawn: 6 },
    HUNGRY_MOOD_WEIGHTS: { walk: 25, idle: 20, look: 10, hop: 0, sit: 40, yawn: 5 },
    // Adult flyers ('hop' is a flutter for kid flyers)
    // 'roost' = fly up and sleep hanging upside down from the top of the screen.
    FLY_MOOD_WEIGHTS: { fly: 45, roost: 8, walk: 10, idle: 15, look: 10, sit: 7, yawn: 5 },
    HUNGRY_FLY_MOOD_WEIGHTS: { fly: 10, roost: 0, walk: 20, idle: 25, look: 5, sit: 40, yawn: 0 },
    // Flyers alternate flapping and gliding (seconds, [min, max]).
    FLAP_TIME: [0.8, 1.6],
    GLIDE_TIME: [1.5, 3.5],
    // Swimmers ('walk' is swimming, 'hop' is a leap out of the water)
    SWIM_MOOD_WEIGHTS: { walk: 50, idle: 15, look: 10, hop: 12, sit: 10, yawn: 3 },
    HUNGRY_SWIM_MOOD_WEIGHTS: { walk: 30, idle: 25, look: 5, hop: 0, sit: 40, yawn: 0 },

    // Physics for hops, drags and tosses (pixels per second)
    GRAVITY: 1800,
    HOP_SPEED: 420,
    DIZZY_DROP: 250,       // falls from higher than this make Pip dizzy

    // Colours (body, highlight, outline, eye, cheek, mouth, feet)
    COLORS: {
      body: '#7fd4a8',
      light: '#c9f5dd',
      outline: '#2b3a42',
      eye: '#2b3a42',
      cheek: '#f49ab3',
      mouth: '#2b3a42',
      feet: '#4fa37b',
      leaf: '#6cc46a',
      petal: '#ff7aa8',
      pollen: '#ffd23f',
      shell: '#fff3d6',
      shellLight: '#ffffff',
      spot: '#9fd8b8',
      wing: '#ffffff',
      fin: '#4fa3c7',
      water: 'rgba(90, 175, 225, 0.45)',
    },
    HUNGRY_COLORS: {
      body: '#a9bfb2',
      light: '#d6e2db',
      feet: '#7f9488',
    },
  };
  if (typeof module !== 'undefined') module.exports = CONFIG;
  else root.CONFIG = CONFIG;
})(this);
