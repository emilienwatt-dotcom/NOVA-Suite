// Original, dependency-free pixel icons for Little Block Wilderness.
// They are decorative: pair each SVG with the existing visible item label.
const SVG = 'http://www.w3.org/2000/svg';
const ink = '#262225';
const wood = '#9b542e';
const woodLight = '#e2a95a';
const woodMid = '#bd783f';
const slate = '#515861';
const rock = '#959da0';
const pale = '#c4c9c6';
const rect = (x, y, width, height, fill) => ['rect', {x, y, width, height, fill}];
const path = (d, fill) => ['path', {d, fill}];

function block(top, left, right, shade) {
  return [
    path('M8 1 15 5v7l-7 4-7-4V5z', ink),
    path('M8 2 14 5 8 8 2 5z', top),
    path('M2 6l5 3v5l-5-3z', left),
    path('M9 9l5-3v5l-5 3z', right),
    path('M3 8l4 2v1L3 9zm7 2 3-2v1l-3 2z', shade),
  ];
}

function pickaxe(head, highlight) {
  return [
    path('M2 2h7v1h2v1h2v2h1v4h-2V8h-2v1H9v1H8v1H7v1H6v1H5v1H2v-3h1v-1h1V9h1V8h1V7h1V6H6V5H2z', ink),
    path('M3 11h1v-1h1V9h1V8h1V7h1v1h1v1H8v1H7v1H6v1H5v1H3z', wood),
    path('M5 10h1V9h1V8h1v1H7v1H6v1H5z', woodLight),
    path('M3 3h6v1h2v1h1v2h1v2h-1V7h-2V6H8V5H6V4H3z', head),
    path('M4 3h5v1h2v1H9V4H4z', highlight),
  ];
}

function axe(head, highlight) {
  return [
    path('M3 2h5v1h3v2h2v3h-1v1h-1v1H9v1H8v1H7v1H6v1H3v-3h1v-1h1V9h1V8H4V7H3V6H2V3h1z', ink),
    path('M4 3h4v1h2v1h2v2h-1v1H7V7H5V6H3V4h1z', head),
    path('M4 4h4v1h2v1H8V5H4z', highlight),
    path('M8 8h2v1H9v1H8v1H7v1H6v1H4v-2h1v-1h1V9h2z', wood),
    path('M7 9h2v1H8v1H7v1H6v-2h1z', woodLight),
  ];
}

function sword(blade, shine) {
  return [
    path('M11 1h4v4h-1v2h-1v1h-1v1h-1v2h-1v1H8v-1H7v1H6v1H5v1H2v-3h1v-1h1V9h1V7h1V6h2V5h1V4h1V2h1z', ink),
    path('M11 2h3v3h-1v2h-1v1h-1v1H8V6h1V5h1V4h1z', blade),
    path('M12 2h2v1h-1v1h-1v1h-1v1h-1v1H9V6h1V5h1V3h1z', shine),
    path('M6 7h1v1h1v1h1v1h1v1H9v-1H7V9H6z', woodLight),
    path('M5 10h2v1H6v1H5v1H3v-1h1v-1h1z', woodMid),
  ];
}

const meat = (red, light) => [
  path('M5 3h7v1h2v2h1v4h-1v2h-2v1H7v1H3v-1H1V9h1V7h1V5h2z', ink),
  path('M5 4h7v1h2v5h-1v1h-2v1H7v1H3v-1H2V9h1V7h1V5h1z', red),
  path('M5 5h5v1H7v1H6v2H5v2H3V9h1V7h1z', light),
  rect(9, 7, 3, 2, light),
];

const icons = Object.freeze({
  grass: block('#81b45b', '#68924d', '#60533a', '#48392d'),
  dirt: block('#b58660', '#895c43', '#694a37', '#593a2c'),
  stone: block(pale, rock, slate, '#737d81'),
  cobblestone: [
    ...block('#b5bcc0', '#868f95', '#59636d', '#404b54'),
    rect(6, 4, 2, 1, '#7e8790'), rect(9, 5, 2, 1, '#8c979f'),
    rect(3, 10, 1, 2, '#515a62'), rect(11, 9, 1, 2, '#48545d'),
  ],
  stone_bricks: [
    ...block('#b6c6cc', '#85969e', '#5e737d', '#425363'),
    path('M5 3h4v1H7v1H5zm4 3h3v1H9zM4 10h1v2H4zm7-2h1v1h-1zm0 4h1v1h-1z', '#465461'),
  ],
  log: [
    path('M5 1h6l3 3v9l-3 2H5l-3-2V4z', ink),
    path('M5 5h6l2-1v8l-3 2H6l-3-2V5z', wood),
    path('M5 2h6l2 2-2 2H5L3 4z', woodLight),
    rect(6, 3, 4, 1, '#b77b43'), rect(5, 7, 1, 5, '#673b28'), rect(9, 7, 1, 6, '#713d25'),
  ],
  leaves: block('#8cb360', '#60854e', '#3d6745', '#2d5737'),
  planks: [
    rect(1, 3, 14, 11, ink),
    rect(2, 4, 12, 3, woodLight), rect(2, 8, 12, 2, woodMid), rect(2, 11, 12, 2, woodLight),
    rect(5, 4, 1, 3, wood), rect(10, 8, 1, 2, '#804821'), rect(7, 11, 1, 2, wood),
  ],
  table: [
    ...block('#d6a86c', '#9f6a43', '#795030', '#543820'),
    path('M5 4h2v1H5zm4-1h2v1H9zM7 6h2v1H7zm4-1h2v1h-2z', '#6e4632'),
    rect(4, 10, 1, 2, '#e9c68d'), rect(11, 9, 1, 2, '#daa369'),
  ],
  stick: [
    path('M11 2h3v3h-1v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v1H5v1H2v-3h1v-1h1V9h1V8h1V7h1V6h1V5h1V4h1V3h1z', ink),
    path('M12 3h1v2h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v1H5v1H3v-2h1v-1h1V9h1V8h1V7h1V6h1V5h1V4h2z', woodLight),
  ],
  wooden_pickaxe: pickaxe(woodMid, woodLight),
  stone_pickaxe: pickaxe(rock, pale),
  pickaxe: pickaxe(rock, pale),
  reinforced_pickaxe: pickaxe('#689a9e', '#a1dcdd'),
  wooden_axe: axe(woodMid, woodLight),
  stone_axe: axe(rock, pale),
  wooden_sword: sword(woodMid, woodLight),
  stone_sword: sword(rock, pale),
  furnace: [
    rect(1, 1, 14, 14, ink), rect(2, 2, 12, 12, slate),
    rect(2, 2, 12, 2, rock), rect(2, 7, 12, 1, '#707d82'),
    rect(4, 4, 8, 2, '#20242b'), rect(4, 9, 8, 4, '#242427'),
    rect(5, 11, 6, 1, '#dd7c46'), rect(7, 10, 2, 1, '#f2bc62'),
  ],
  coal: [
    path('M6 2h4v2h3v3h1v4h-2v2H9v1H4v-2H2V8h1V6h1V4h2z', ink),
    path('M6 3h4v2h3v3h-2v3H9v2H5v-2H3V8h1V6h2z', '#474551'),
    path('M6 4h3v2H6v1H5V6h1zm3 4h2v1H9z', '#7f7a88'),
  ],
  coal_ore: [
    ...block('#a7aab0', '#798085', '#545d66', '#3a424a'),
    rect(5, 4, 2, 1, ink), rect(10, 5, 2, 1, ink),
    rect(4, 9, 2, 2, ink), rect(10, 10, 2, 2, ink),
  ],
  torch: [
    rect(7, 7, 3, 7, ink), rect(8, 8, 1, 5, woodLight),
    path('M7 2h2v1h1v2h1v2H6V5h1z', '#ef8852'),
    path('M8 3h1v2h1v1H7V5h1z', '#ffe18a'),
  ],
  raw_beef: meat('#b74762', '#e99291'),
  cooked_beef: meat('#974b2e', '#e7a365'),
  apple: [
    path('M8 3V1h3v2h1v1h2v3h1v4h-2v2h-2v1H5v-1H3v-2H1V7h1V4h3V3z', ink),
    path('M5 4h2v1h2V4h3v1h1v3h1v3h-2v2h-2v-1H6v1H4v-2H2V7h1V5h2z', '#c95452'),
    rect(4, 6, 2, 2, '#ec8a72'), rect(9, 2, 2, 2, '#81a953'),
  ],
  timber_tiles: block('#e5b574', '#ad764c', '#80563b', '#604227'),
  packed_earth: block('#a07b60', '#7c5846', '#5d4337', '#4d372a'),
});

const fallback = block('#a3bac3', '#788e99', '#546773', '#3d4d55');

export function createItemIcon(type) {
  const svg = document.createElementNS(SVG, 'svg');
  const attrs = {
    viewBox: '0 0 16 16', width: '24', height: '24', class: 'item-icon',
    'aria-hidden': 'true', focusable: 'false', 'shape-rendering': 'crispEdges',
  };
  for (const [name, value] of Object.entries(attrs)) svg.setAttribute(name, value);
  const art = Object.hasOwn(icons, type) ? icons[type] : fallback;
  for (const [tag, attributes] of art) {
    const element = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    svg.append(element);
  }
  return svg;
}
