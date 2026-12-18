/**
 * The island's design, by hand: its coast, its mountains, its towns, its
 * roads and the routes ridden on them. Everything else (relief, road heights,
 * scenery) is computed from this plan.
 *
 * Designed for how people ride:
 * - flat loops around the harbour for ERG sessions and warm-ups;
 * - rolling roads through the vineyards for endurance;
 * - three cols across the northern range, of 5, 7 and 11 km, each crossing
 *   to the other side: no road ends at a summit, every climb is part of a
 *   loop and descends somewhere new;
 * - a balcony road along the range, to link the cols high up;
 * - a coast road all round, cliffs in the north, beaches in the south;
 * - a gravel coastal trail around the lighthouse cape.
 *
 * Axes: x east, z south, metres from the island's centre.
 */

export type Point = [number, number];

/** The coastline, clockwise from the west cape; smoothed into a curve */
export const COAST: Point[] = [
  [-5300, 600],
  [-5050, -350],
  [-4650, -1250],
  [-3850, -2050],
  [-2850, -2650],
  [-1650, -3050],
  [-400, -3300],
  [900, -3250],
  [2150, -3000],
  [3250, -2650],
  [4150, -2050],
  [4800, -1350],
  [5150, -650],
  [5650, -250],
  [5700, 450],
  [5150, 650],
  [4650, 1050],
  [4450, 1700],
  [3950, 2350],
  [3050, 2850],
  [1950, 3150],
  [950, 3150],
  [350, 2900],
  [-250, 3050],
  [-950, 3300],
  [-2050, 3350],
  [-3100, 3100],
  [-3900, 2600],
  [-4500, 1900],
  [-5000, 1200],
];

/**
 * Mountain ridges: crest lines, with the crest's height at each point. Cols
 * are the low points of a crest where a road crosses.
 */
export interface Ridge {
  crest: { at: Point; height: number }[];
  /** m from the crest to the foot of its slopes, south side */
  width: number;
  /** The same on the north side, when it differs: steeper to the sea */
  widthNorth?: number;
}

export const RIDGES: Ridge[] = [
  {
    // The northern range: Mont Ouest, Col de l'Ouest, the Grand Pic, Col du
    // Pic, the Dents de l'Est, Col de l'Est
    width: 2100,
    widthNorth: 1500,
    crest: [
      { at: [-3400, -1350], height: 240 },
      { at: [-2300, -1550], height: 620 },
      { at: [-1150, -1450], height: 430 },
      { at: [200, -1700], height: 880 },
      { at: [1250, -1600], height: 640 },
      { at: [2350, -1450], height: 720 },
      { at: [3300, -1100], height: 400 },
      { at: [4250, -800], height: 470 },
      { at: [4900, -450], height: 240 },
    ],
  },
  {
    // The southern downs, between the beaches and the central valley
    width: 900,
    crest: [
      { at: [-4200, 1500], height: 110 },
      { at: [-3100, 1700], height: 210 },
      { at: [-1900, 1950], height: 150 },
    ],
  },
  {
    // The vineyard hills, east of the valley
    width: 1000,
    crest: [
      { at: [1500, 1600], height: 140 },
      { at: [2600, 1100], height: 260 },
      { at: [3500, 600], height: 190 },
    ],
  },
];

/**
 * Single hills rising from the lowlands, rounded, each with a village
 * perched on it or a road over its shoulder: the short sharp climbs
 * between the big cols
 */
export interface Hill {
  at: Point;
  height: number;
  /** m from the top to the foot */
  radius: number;
}

export const HILLS: Hill[] = [
  // Saint-Pons, perched above the harbour's eastern bay
  { at: [1750, 1650], height: 105, radius: 750 },
  // La Garde, on the western downs
  { at: [-3450, 1650], height: 115, radius: 800 },
  // Les Mas, the western hills
  { at: [-3150, -450], height: 140, radius: 1100 },
  // The old town's knoll
  { at: [-1500, 1950], height: 60, radius: 600 },
  // Le Puy, a round hill in the middle of the island
  { at: [-150, -150], height: 190, radius: 900 },
];

/**
 * Coves where the cliffs open onto the sea: the coast drawn in as a small
 * bay, the land sloping gently down to the water around it, a fishing
 * port at its head. `at` is on the coast as drawn; the bay reaches
 * `bay` m inland of it, the land is lowered within `radius`
 */
export interface Cove {
  id: string;
  at: Point;
  bay: number;
  radius: number;
}

export const COVES: Cove[] = [
  // Cala Bianca, under the western cliffs
  { id: 'port-ouest', at: [-5010, 1240], bay: 130, radius: 650 },
  // Port-Merle, between the south-east and the lighthouse's cape
  { id: 'port-est', at: [4300, 1990], bay: 120, radius: 620 },
];

/** A lake in the central valley, its surface this high */
export const LAKE = { at: [-900, 400] as Point, radius: 520, level: 62 };

export type Surface = 'asphalt' | 'gravel';

export interface PlanNode {
  id: string;
  at: Point;
  /** Height of the road here, m; from the relief when not set */
  height?: number;
  /** A town or a landmark here, for the scenery and the names */
  place?: 'harbour' | 'village' | 'col' | 'lighthouse' | 'cove';
  /** Placed at the end of this edge's serpentine rather than at `at` */
  snapTo?: string;
}

export const NODES: PlanNode[] = [
  { id: 'harbour', at: [350, 2650], place: 'harbour' },
  { id: 'harbour-east', at: [1500, 2900] },
  { id: 'harbour-west', at: [-900, 2950] },
  /** Behind the harbour, where the valley road leaves the back road */
  { id: 'harbour-north', at: [300, 2370] },
  { id: 'beaches', at: [-2900, 2850], place: 'village' },
  { id: 'west', at: [-4550, 450], place: 'village' },
  { id: 'north-west', at: [-3500, -2250], place: 'village' },
  { id: 'nw-coast', at: [-1700, -2850], snapTo: 'col-ouest-north' },
  { id: 'north', at: [-150, -3000], snapTo: 'col-pic-north' },
  {
    id: 'north-east',
    at: [3300, -2400],
    place: 'village',
    snapTo: 'col-est-north',
  },
  { id: 'east', at: [4850, -150], place: 'village' },
  { id: 'lighthouse', at: [5450, 150], place: 'lighthouse' },
  { id: 'south-east', at: [3400, 2350] },
  { id: 'valley', at: [-300, 1250] },
  { id: 'lake-west', at: [-2300, 650] },
  { id: 'vineyards', at: [2100, 450] },
  { id: 'pic-foot', at: [550, 150] },
  /** Halfway up the Col du Pic, where the Route des Crêtes arrives: set
   *  by the climb's fourth hairpin */
  { id: 'pic-balcony', at: [600, -600], height: 360, snapTo: 'pic-lower' },
  // The villages perched on the lowland hills, the old town, Les Mas
  { id: 'saint-pons', at: [1750, 1600], place: 'village' },
  { id: 'la-garde', at: [-3450, 1600], place: 'village' },
  { id: 'les-mas', at: [-3100, -500], place: 'village' },
  { id: 'old-town', at: [-1500, 1950], place: 'village' },
  /** Over Le Puy's western shoulder */
  { id: 'puy-pass', at: [-600, -450] },
  /** Col de la Croix, the low pass at the western end of the range */
  { id: 'col-croix', at: [-3350, -1300], place: 'col' },
  { id: 'col-ouest', at: [-1150, -1450], height: 430, place: 'col' },
  { id: 'col-pic', at: [1250, -1600], height: 660, place: 'col' },
  { id: 'col-est', at: [3300, -1100], height: 400, place: 'col' },
  // The fishing ports at the head of the coves, down by the water
  { id: 'port-ouest', at: [-4800, 1210], place: 'cove' },
  { id: 'port-est', at: [4140, 1880], place: 'cove' },
];

export interface PlanEdge {
  id: string;
  from: string;
  to: string;
  /** Points the road passes through, in order (before the serpentine) */
  via: Point[];
  /** Legs on the contours, after `via` */
  serpentine?: Serpentine;
  /** Points after the serpentine, on the way to `to` */
  after?: Point[];
  /** Never steeper than this */
  maxGrade: number;
  /**
   * How its height is set: following the lie of the land, or graded
   * evenly from one end to the other like a mountain road, the land then
   * shaped around it
   */
  profile?: 'terrain' | 'graded';
  surface?: Surface;
}

/**
 * A mountain road gaining height across a slope, the way real ones are
 * laid: legs that each follow the contour lines, from one side of a span to
 * the other, each a little higher than the last, joined by hairpins. The
 * legs are found on the relief, so the road lies on the mountain instead of
 * being dug into it.
 */
export interface Serpentine {
  /** The span the legs cross, its two ends */
  across: [Point, Point];
  /**
   * Heights of the first leg's start and the last leg's end, m; by default
   * the heights of the road's two junctions
   */
  heights?: [number, number];
  legs: number;
  /** m up and down the slope to look for the contour */
  reach: number;
}

const graded = { profile: 'graded' as const };

export const EDGES: PlanEdge[] = [
  // The harbour: a flat loop of the seafront and the back road
  {
    id: 'seafront-east',
    from: 'harbour',
    to: 'harbour-east',
    via: [[900, 2950]],
    maxGrade: 0.03,
  },
  {
    id: 'seafront-west',
    from: 'harbour-west',
    to: 'harbour',
    via: [[-300, 2930]],
    maxGrade: 0.03,
  },
  {
    id: 'back-road-east',
    from: 'harbour-east',
    to: 'harbour-north',
    via: [[900, 2450]],
    maxGrade: 0.04,
  },
  {
    id: 'back-road-west',
    from: 'harbour-north',
    to: 'harbour-west',
    via: [[-500, 2550]],
    maxGrade: 0.04,
  },
  {
    id: 'harbour-climb',
    from: 'harbour',
    to: 'harbour-north',
    via: [],
    maxGrade: 0.06,
  },
  // The coast road, clockwise
  {
    id: 'beach-road',
    from: 'beaches',
    to: 'harbour-west',
    via: [[-2050, 3050]],
    maxGrade: 0.04,
  },
  {
    id: 'west-coast-south',
    from: 'west',
    to: 'beaches',
    via: [
      [-4400, 1500],
      [-3800, 2300],
    ],
    maxGrade: 0.06,
  },
  {
    id: 'west-coast-north',
    from: 'north-west',
    to: 'west',
    via: [
      [-4300, -1400],
      [-4700, -500],
    ],
    maxGrade: 0.07,
  },
  {
    id: 'north-coast-west',
    from: 'nw-coast',
    to: 'north-west',
    via: [[-2600, -2650]],
    maxGrade: 0.08,
  },
  {
    id: 'north-coast-middle',
    from: 'north',
    to: 'nw-coast',
    via: [[-900, -3000]],
    maxGrade: 0.08,
  },
  {
    id: 'north-coast-east',
    from: 'north-east',
    to: 'north',
    via: [
      [2200, -2850],
      [1000, -3050],
    ],
    maxGrade: 0.08,
  },
  {
    id: 'east-corniche',
    from: 'east',
    to: 'north-east',
    via: [
      [4700, -1000],
      [4100, -1900],
    ],
    maxGrade: 0.08,
  },
  {
    id: 'east-coast',
    from: 'south-east',
    to: 'east',
    via: [
      [4250, 1550],
      [4500, 700],
    ],
    maxGrade: 0.06,
  },
  {
    id: 'south-coast-east',
    from: 'harbour-east',
    to: 'south-east',
    via: [[2400, 2950]],
    maxGrade: 0.05,
  },
  // The lighthouse cape: a gravel trail round it, no dead end
  {
    id: 'cape-south',
    from: 'east',
    to: 'lighthouse',
    via: [[5250, 300]],
    maxGrade: 0.08,
    surface: 'gravel',
  },
  {
    id: 'cape-north',
    from: 'lighthouse',
    to: 'east',
    via: [[5350, -250]],
    maxGrade: 0.08,
    surface: 'gravel',
  },
  // The shore roads: along the cliff tops, down into the coves and their
  // ports, and up again
  {
    id: 'west-corniche',
    from: 'west',
    to: 'port-ouest',
    via: [
      [-4930, 560],
      [-4990, 920],
    ],
    maxGrade: 0.07,
  },
  {
    id: 'west-shore',
    from: 'port-ouest',
    to: 'beaches',
    via: [
      [-4640, 1640],
      [-4330, 2020],
      [-3800, 2560],
      [-3350, 2880],
    ],
    maxGrade: 0.07,
  },
  {
    id: 'east-shore-south',
    from: 'south-east',
    to: 'port-est',
    via: [[3820, 2300]],
    maxGrade: 0.07,
  },
  {
    id: 'east-shore-north',
    from: 'port-est',
    to: 'lighthouse',
    via: [
      [4460, 1480],
      [4760, 1000],
      [5000, 640],
      [5300, 480],
    ],
    maxGrade: 0.07,
  },
  // Inland: the valley, the lake, the vineyards
  {
    id: 'valley-road',
    from: 'harbour-north',
    to: 'valley',
    via: [[200, 1950]],
    maxGrade: 0.05,
  },
  {
    id: 'lake-road',
    from: 'valley',
    to: 'lake-west',
    via: [
      [-1100, 1050],
      [-1750, 950],
    ],
    maxGrade: 0.05,
  },
  {
    id: 'downs-road',
    from: 'lake-west',
    to: 'beaches',
    via: [
      [-2700, 1500],
      [-2700, 2250],
    ],
    maxGrade: 0.08,
  },
  {
    id: 'lake-west-road',
    from: 'lake-west',
    to: 'west',
    via: [[-3400, 450]],
    maxGrade: 0.06,
  },
  {
    id: 'vineyard-road',
    from: 'valley',
    to: 'vineyards',
    via: [
      [700, 1150],
      [1450, 700],
    ],
    maxGrade: 0.07,
  },
  {
    id: 'vineyard-south',
    from: 'vineyards',
    to: 'south-east',
    via: [
      [2600, 1300],
      [3100, 1900],
    ],
    maxGrade: 0.08,
  },
  {
    id: 'vineyard-east',
    from: 'vineyards',
    to: 'east',
    via: [
      [3100, 250],
      [4100, 0],
    ],
    maxGrade: 0.07,
  },
  {
    id: 'pic-approach',
    from: 'valley',
    to: 'pic-foot',
    via: [[150, 650]],
    maxGrade: 0.05,
  },
  // Col de l'Ouest from the lake: about 6 km at 6.5 %, the gentle one
  {
    id: 'col-ouest-south',
    from: 'lake-west',
    to: 'col-ouest',
    via: [[-2150, 250]],
    serpentine: {
      across: [
        [-1950, -300],
        [-1050, -300],
      ],
      heights: [70, 410],
      legs: 4,
      reach: 1300,
    },
    maxGrade: 0.08,
    ...graded,
  },
  // ...and down to the north coast, hairpins over the sea
  {
    id: 'col-ouest-north',
    from: 'col-ouest',
    to: 'nw-coast',
    serpentine: {
      across: [
        [-1050, -2100],
        [-1850, -2100],
      ],
      heights: [410, 50],
      legs: 5,
      reach: 900,
    },
    via: [],
    maxGrade: 0.085,
    ...graded,
  },
  // Col du Pic: 9 km from the valley in eight long hairpins, the Route des
  // Crêtes joining after the fourth
  {
    id: 'pic-lower',
    from: 'pic-foot',
    to: 'pic-balcony',
    via: [],
    serpentine: {
      across: [
        [600, -500],
        [1700, -500],
      ],
      heights: [90, 360],
      legs: 3,
      reach: 1300,
    },
    maxGrade: 0.08,
    ...graded,
  },
  {
    id: 'pic-upper',
    from: 'pic-balcony',
    to: 'col-pic',
    via: [],
    serpentine: {
      across: [
        [600, -500],
        [1700, -500],
      ],
      heights: [360, 640],
      legs: 3,
      reach: 1500,
    },
    maxGrade: 0.085,
    ...graded,
  },
  // ...and the north face: seven hairpins down to the sea
  {
    id: 'col-pic-north',
    from: 'col-pic',
    to: 'north',
    via: [],
    serpentine: {
      across: [
        [1000, -2300],
        [-250, -2300],
      ],
      heights: [630, 45],
      legs: 5,
      reach: 900,
    },
    maxGrade: 0.09,
    ...graded,
  },
  // Col de l'Est from the vineyards: 5 km at 6 %
  {
    id: 'col-est-south',
    from: 'vineyards',
    to: 'col-est',
    via: [[2500, 150]],
    serpentine: {
      across: [
        [2700, -400],
        [3550, -400],
      ],
      heights: [150, 385],
      legs: 3,
      reach: 1100,
    },
    maxGrade: 0.085,
    ...graded,
  },
  {
    id: 'col-est-north',
    from: 'col-est',
    to: 'north-east',
    via: [],
    serpentine: {
      across: [
        [3700, -1800],
        [2900, -1800],
      ],
      heights: [385, 45],
      legs: 4,
      reach: 800,
    },
    maxGrade: 0.09,
    ...graded,
  },
  // The old town, between the harbour, the valley and the lake
  {
    id: 'old-harbour',
    from: 'harbour-west',
    to: 'old-town',
    via: [[-1250, 2500]],
    maxGrade: 0.07,
  },
  {
    id: 'old-valley',
    from: 'old-town',
    to: 'valley',
    via: [[-900, 1650]],
    maxGrade: 0.07,
  },
  {
    id: 'old-lake',
    from: 'old-town',
    to: 'lake-west',
    via: [[-2000, 1450]],
    maxGrade: 0.07,
  },
  // Saint-Pons on its hill: a road up from each side, short and steep
  {
    id: 'pons-south',
    from: 'harbour-east',
    to: 'saint-pons',
    via: [[1650, 2300]],
    maxGrade: 0.09,
  },
  {
    id: 'pons-west',
    from: 'saint-pons',
    to: 'valley',
    via: [
      [900, 1700],
      [300, 1450],
    ],
    maxGrade: 0.09,
  },
  {
    id: 'pons-north',
    from: 'saint-pons',
    to: 'vineyards',
    via: [[2000, 1000]],
    maxGrade: 0.09,
  },
  {
    id: 'pons-east',
    from: 'saint-pons',
    to: 'south-east',
    via: [[2550, 2050]],
    maxGrade: 0.08,
  },
  // Over Le Puy's shoulder, from the valley to the foot of the Pic
  {
    id: 'puy-south',
    from: 'valley',
    to: 'puy-pass',
    via: [
      [-350, 550],
      [-650, 100],
    ],
    maxGrade: 0.1,
  },
  {
    id: 'puy-north',
    from: 'puy-pass',
    to: 'pic-foot',
    via: [[60, -230]],
    maxGrade: 0.1,
  },
  // Les Mas, in the western hills, and the Col de la Croix behind it
  {
    id: 'mas-south',
    from: 'lake-west',
    to: 'les-mas',
    via: [[-2700, 0]],
    maxGrade: 0.08,
  },
  {
    id: 'mas-west',
    from: 'les-mas',
    to: 'west',
    via: [[-4000, -100]],
    maxGrade: 0.08,
  },
  {
    id: 'mas-croix',
    from: 'les-mas',
    to: 'col-croix',
    via: [[-3250, -950]],
    maxGrade: 0.09,
  },
  {
    id: 'croix-north',
    from: 'col-croix',
    to: 'north-west',
    via: [[-3450, -1800]],
    maxGrade: 0.09,
  },
  // La Garde on the downs, and the gravel track back to the lake
  {
    id: 'garde-south',
    from: 'beaches',
    to: 'la-garde',
    via: [[-3150, 2250]],
    maxGrade: 0.09,
  },
  {
    id: 'garde-west',
    from: 'la-garde',
    to: 'west',
    via: [[-4050, 1100]],
    maxGrade: 0.08,
  },
  {
    id: 'garde-track',
    from: 'la-garde',
    to: 'lake-west',
    via: [[-3000, 1000]],
    maxGrade: 0.1,
    surface: 'gravel',
  },
  // La Route des Crêtes: from Col de l'Ouest along the range's southern
  // face, on its contours, to the Pic's balcony
  {
    id: 'crest-road',
    from: 'col-ouest',
    to: 'pic-balcony',
    via: [],
    serpentine: {
      across: [
        [-1050, -900],
        [600, -900],
      ],
      heights: [420, 365],
      legs: 1,
      reach: 1100,
    },
    maxGrade: 0.07,
    ...graded,
  },
];

export interface PlanRoute {
  id: string;
  /** Paraglide key of its name */
  nameKey: string;
  /** What the route is for, shown in the hub */
  kind: 'flat' | 'rolling' | 'climb' | 'epic' | 'gravel';
  /** The edges in riding order; "!" rides an edge backwards */
  legs: string[];
}

export const ROUTES: PlanRoute[] = [
  {
    id: 'old-town',
    nameKey: 'world_route_old_town',
    kind: 'rolling',
    legs: [
      'seafront-west!',
      'old-harbour',
      'old-valley',
      'valley-road!',
      'harbour-climb!',
    ],
  },
  {
    id: 'saint-pons',
    nameKey: 'world_route_saint_pons',
    kind: 'climb',
    legs: [
      'seafront-east',
      'pons-south',
      'pons-west',
      'valley-road!',
      'harbour-climb!',
    ],
  },
  {
    id: 'le-puy',
    nameKey: 'world_route_le_puy',
    kind: 'climb',
    legs: [
      'harbour-climb',
      'valley-road',
      'puy-south',
      'puy-north',
      'pic-approach!',
      'valley-road!',
      'harbour-climb!',
    ],
  },
  {
    id: 'la-garde',
    nameKey: 'world_route_la_garde',
    kind: 'rolling',
    legs: [
      'seafront-west!',
      'beach-road!',
      'garde-south',
      'garde-west',
      'west-coast-south',
      'beach-road',
      'seafront-west',
    ],
  },
  {
    id: 'vineyard-hills',
    nameKey: 'world_route_vineyard_hills',
    kind: 'rolling',
    legs: [
      'seafront-east',
      'pons-south',
      'pons-north',
      'vineyard-south',
      'pons-east!',
      'pons-west',
      'valley-road!',
      'harbour-climb!',
    ],
  },
  {
    id: 'col-croix',
    nameKey: 'world_route_col_croix',
    kind: 'climb',
    legs: [
      'harbour-climb',
      'valley-road',
      'old-valley!',
      'old-lake',
      'mas-south',
      'mas-croix',
      'croix-north',
      'west-coast-north',
      'lake-west-road!',
      'old-lake!',
      'old-harbour!',
      'seafront-west',
    ],
  },
  {
    id: 'pinede',
    nameKey: 'world_route_pinede',
    kind: 'gravel',
    legs: [
      'seafront-west!',
      'old-harbour',
      'old-lake',
      'garde-track!',
      'garde-south!',
      'beach-road',
      'seafront-west',
    ],
  },
  {
    id: 'grand-tour',
    nameKey: 'world_route_grand_tour',
    kind: 'epic',
    legs: [
      'seafront-east',
      'pons-south',
      'pons-north',
      'col-est-south',
      'col-est-north',
      'north-coast-east',
      'col-pic-north!',
      'pic-upper!',
      'pic-lower!',
      'puy-north!',
      'puy-south!',
      'old-valley!',
      'old-lake',
      'mas-south',
      'mas-croix',
      'croix-north',
      'west-coast-north',
      'garde-west!',
      'garde-south!',
      'beach-road',
      'seafront-west',
    ],
  },
  {
    id: 'harbour',
    nameKey: 'world_route_harbour',
    kind: 'flat',
    legs: [
      'seafront-east',
      'back-road-east',
      'back-road-west',
      'seafront-west',
    ],
  },
  {
    id: 'beaches',
    nameKey: 'world_route_beaches',
    kind: 'rolling',
    legs: [
      'seafront-east',
      'back-road-east',
      'back-road-west',
      'beach-road!',
      'downs-road!',
      'lake-road!',
      'valley-road!',
      'harbour-climb!',
    ],
  },
  {
    id: 'vineyards',
    nameKey: 'world_route_vineyards',
    kind: 'rolling',
    legs: [
      'harbour-climb',
      'valley-road',
      'vineyard-road',
      'vineyard-south',
      'south-coast-east!',
      'back-road-east',
      'back-road-west',
      'seafront-west',
    ],
  },
  {
    id: 'col-ouest',
    nameKey: 'world_route_col_ouest',
    kind: 'climb',
    legs: [
      'harbour-climb',
      'valley-road',
      'lake-road',
      'col-ouest-south',
      'col-ouest-north',
      'north-coast-west',
      'west-coast-north',
      'west-coast-south',
      'beach-road',
      'seafront-west',
    ],
  },
  {
    id: 'col-pic',
    nameKey: 'world_route_col_pic',
    kind: 'climb',
    legs: [
      'harbour-climb',
      'valley-road',
      'pic-approach',
      'pic-lower',
      'pic-upper',
      'col-pic-north',
      'north-coast-east!',
      'col-est-north!',
      'col-est-south!',
      'vineyard-road!',
      'valley-road!',
      'harbour-climb!',
    ],
  },
  {
    id: 'col-est',
    nameKey: 'world_route_col_est',
    kind: 'climb',
    legs: [
      'harbour-climb',
      'valley-road',
      'vineyard-road',
      'col-est-south',
      'col-est-north',
      'east-corniche!',
      'east-coast!',
      'south-coast-east!',
      'back-road-east',
      'back-road-west',
      'seafront-west',
    ],
  },
  {
    id: 'crests',
    nameKey: 'world_route_crests',
    kind: 'epic',
    legs: [
      'harbour-climb',
      'valley-road',
      'lake-road',
      'col-ouest-south',
      'crest-road',
      'pic-upper',
      'col-pic-north',
      'north-coast-middle',
      'col-ouest-north!',
      'col-ouest-south!',
      'lake-road!',
      'valley-road!',
      'harbour-climb!',
    ],
  },
  {
    id: 'island-tour',
    nameKey: 'world_route_island_tour',
    kind: 'rolling',
    legs: [
      'seafront-east',
      'south-coast-east',
      'east-coast',
      'east-corniche',
      'north-coast-east',
      'north-coast-middle',
      'north-coast-west',
      'west-coast-north',
      'west-coast-south',
      'beach-road',
      'seafront-west',
    ],
  },
  {
    id: 'lighthouse',
    nameKey: 'world_route_lighthouse',
    kind: 'gravel',
    legs: [
      'seafront-east',
      'south-coast-east',
      'east-coast',
      'cape-south',
      'cape-north',
      'vineyard-east!',
      'vineyard-road!',
      'valley-road!',
      'harbour-climb!',
    ],
  },
  {
    id: 'cote-sauvage',
    nameKey: 'world_route_cote_sauvage',
    kind: 'rolling',
    legs: [
      'seafront-west!',
      'beach-road!',
      'west-shore!',
      'west-corniche!',
      'west-coast-south',
      'beach-road',
      'seafront-west',
    ],
  },
  {
    id: 'criques',
    nameKey: 'world_route_criques',
    kind: 'rolling',
    legs: [
      'seafront-east',
      'south-coast-east',
      'east-shore-south',
      'east-shore-north',
      'cape-south!',
      'east-coast!',
      'south-coast-east!',
      'seafront-east!',
    ],
  },
  {
    id: 'three-cols',
    nameKey: 'world_route_three_cols',
    kind: 'epic',
    legs: [
      'harbour-climb',
      'valley-road',
      'lake-road',
      'col-ouest-south',
      'col-ouest-north',
      'north-coast-middle!',
      'col-pic-north!',
      'pic-upper!',
      'pic-lower!',
      'pic-approach!',
      'vineyard-road',
      'col-est-south',
      'col-est-north',
      'east-corniche!',
      'east-coast!',
      'south-coast-east!',
      'back-road-east',
      'back-road-west',
      'seafront-west',
    ],
  },
];
