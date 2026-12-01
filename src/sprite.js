// The pet's pixel art. Each string is one row, 16 pixels wide.
// Letters map to colours in config.js:
//   O outline  B body  L highlight  F feet  . transparent
// Eyes, mouth and cheeks are drawn on top in code (see renderer.js) so
// they can change with mood.
(function (root) {
  const BODY = [
    '......OOOO......',
    '....OOBBBBOO....',
    '...OBBBBBBBBO...',
    '..OBLLBBBBBBBO..',
    '..OBLBBBBBBBBO..',
    '.OBBBBBBBBBBBBO.',
    '.OBBBBBBBBBBBBO.',
    '.OBBBBBBBBBBBBO.',
    '.OBBBBBBBBBBBBO.',
    '.OBBBBBBBBBBBBO.',
    '..OBBBBBBBBBBO..',
    '...OOBBBBBBOO...',
  ];

  // Things on Pip's head, drawn just above the body's top row.
  // G leaf, P petal, Y pollen, W wing/feather, T fin.
  const HEAD = {
    kid: [
      '........O.......',
      '.......OGO......',
    ],
    sprout: [
      '.....OO...OO....',
      '....OGGO.OGGO...',
      '.....OGGOGGO....',
    ],
    bloom: [
      '.....OPPPO......',
      '....OPPYPPO.....',
      '.....OPPPGO.....',
    ],
    grumble: [
      '...O...O..O.....',
      '...BO.OBOOB.....',
      '...OBOBBOBO.....',
    ],
    tuft: [
      '.......O........',
      '......OWO.......',
    ],
    crest: [
      '....OO..........',
      '...OWWO.OO......',
      '....OWWOWWO.....',
    ],
    finSmall: [
      '.......OO.......',
      '......OTTO......',
    ],
    fin: [
      '......OO........',
      '.....OTTOO......',
      '.....OTTTTO.....',
    ],
  };

  // Wings for the sky line. Drawn on Pip's left side at (x, y) in body
  // coordinates, and mirrored onto the right side. Two flap frames each.
  const WINGS = {
    small: {
      up:   { x: -1, y: 5, rows: ['OO.', 'OWO', '.OO'] },
      down: { x: -1, y: 6, rows: ['.OO', 'OWO', 'OO.'] },
    },
    big: {
      up:   { x: -4, y: 2, rows: ['OO....', 'OWO...', 'OWWO..', 'OWWWO.', '.OWWWO', '..OOOO'] },
      down: { x: -4, y: 6, rows: ['..OOOO', '.OWWWO', 'OWWWO.', 'OWWO..', 'OWO...', 'OO....'] },
    },
  };

  // Tails for the sea line, behind Pip (left side when facing right).
  const TAILS = {
    small: { x: -2, y: 5, rows: ['OO.', 'OTO', 'OTO', 'OO.'] },
    big:   { x: -4, y: 4, rows: ['OO...', 'OTO..', 'OTTOO', 'OTTOO', 'OTO..', 'OO...'] },
  };

  // The egg (same 16 x 13 grid). S shell, W shine, D spots.
  const EGG = [
    '................',
    '......OOOO......',
    '.....OWWSSO.....',
    '....OWSSSSSO....',
    '....OWSSDSSO....',
    '...OSSSSSSSSO...',
    '...OSDSSSSDSO...',
    '...OSSSSSSSSO...',
    '...OSSSDDSSSO...',
    '...OSSSSSSSSO...',
    '...OSSSSSSSSO...',
    '....OSSSSSSO....',
    '.....OOOOOO.....',
  ];
  // Cracks appear in three steps as hatching gets close.
  const EGG_CRACKS = [
    [[7, 5], [8, 6]],
    [[9, 5], [10, 6], [6, 6]],
    [[5, 7], [11, 7], [4, 6], [12, 6]],
  ];

  // Feet rows (drawn under the body). Two walk frames + standing.
  const FEET = {
    stand: '....FF....FF....',
    walkA: '...FF......FF...',
    walkB: '.....FF..FF.....',
  };

  // Face pixels as [x, y] (sprite faces right; flipped in code for left).
  const FACE = {
    eyesOpen:   [[8, 5], [8, 6], [11, 5], [11, 6]],
    eyesBlink:  [[8, 6], [11, 6]],
    eyesHappy:  [[6, 6], [7, 5], [8, 6], [11, 6], [12, 5], [13, 6]],
    eyesDroopy: [[7, 6], [8, 6], [11, 6], [12, 6]],
    eyesClosed: [[7, 6], [8, 6], [11, 6], [12, 6]],
    eyesWide:   [[7, 5], [8, 5], [7, 6], [8, 6], [11, 5], [12, 5], [11, 6], [12, 6]],
    eyesDizzy:  [[6, 5], [8, 5], [7, 6], [6, 7], [8, 7], [11, 5], [13, 5], [12, 6], [11, 7], [13, 7]],
    eyesGrumpy: [[8, 5], [8, 6], [11, 5], [11, 6], [7, 3], [8, 4], [12, 3], [11, 4]],
    mouthFlat:  [[8, 8], [9, 8], [10, 8], [11, 8]],
    mouthTiny:  [[9, 8]],
    mouthYawn:  [[9, 8], [10, 8], [9, 9], [10, 9], [9, 10], [10, 10]],
    mouthWobbly:[[8, 9], [9, 8], [10, 9], [11, 8]],
    mouthSmile: [[9, 8], [10, 8]],
    mouthOpen:  [[9, 8], [10, 8], [9, 9], [10, 9]],
    mouthSad:   [[9, 8], [10, 8], [8, 9], [11, 9]],
    cheeks:     [[7, 7], [12, 7]],
  };

  // A little apple for the "I'm hungry" bubble and eating.
  const APPLE = [
    '...g..',
    '..g...',
    '.rrrr.',
    'rrrwrr',
    'rrrrrr',
    'rrrrrr',
    '.rrrr.',
  ];
  const HEART = [
    '.h.h.',
    'hhhhh',
    'hhhhh',
    '.hhh.',
    '..h..',
  ];

  const STAR = [
    '..y..',
    '.yyy.',
    'yyyyy',
    '.yyy.',
    '..y..',
  ];

  const SPRITE = { BODY, HEAD, WINGS, TAILS, EGG, EGG_CRACKS, FEET, FACE, APPLE, HEART, STAR, WIDTH: 16, HEIGHT: 13 };
  if (typeof module !== 'undefined') module.exports = SPRITE;
  else root.SPRITE = SPRITE;
})(this);
