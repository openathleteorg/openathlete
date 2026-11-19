import * as THREE from 'three';

/**
 * The arches over the road, in the world's own cartoon style: two rounded,
 * painted pillars, a thick printed banner across, a string of pennants
 * under it, and a line painted on the road. What the arch marks shows in
 * its colours, from afar:
 * - the top of a col (KOM): white with red polka dots;
 * - a sprint: green with white chevrons;
 * - the start and finish: OpenAthlete's night blue, cyan, chequers.
 * Nothing glows: it is lit by the sun like the rest of the island.
 */
export type ArchKind = 'kom' | 'sprint' | 'start';

const STYLE: Record<
  ArchKind,
  {
    label: string;
    banner: string;
    ink: string;
    pattern: 'dots' | 'chevrons' | 'chequers';
    patternColour: string;
    /** The pennants' second colour and the line on the road */
    light: number;
    /** The pillars' paint */
    body: number;
  }
> = {
  kom: {
    label: 'KOM',
    banner: '#fbf8f1',
    ink: '#d7262f',
    pattern: 'dots',
    patternColour: '#e33a42',
    light: 0xd8323a,
    body: 0xf6f4ee,
  },
  sprint: {
    label: 'SPRINT',
    banner: '#17b85a',
    ink: '#ffffff',
    pattern: 'chevrons',
    patternColour: '#48e889',
    light: 0xf6f4ee,
    body: 0x1f8a46,
  },
  start: {
    label: 'OPENATHLETE',
    banner: '#13205f',
    ink: '#ffffff',
    pattern: 'chequers',
    patternColour: '#6ec1fc',
    light: 0x6ec1fc,
    body: 0x13205f,
  },
};

/** The banner's face: its pattern on a strip that scrolls, its word fixed */
function bannerTextures(kind: ArchKind) {
  const style = STYLE[kind];
  // The pattern: tiles along the banner, scrolled by its texture's offset
  const pattern = document.createElement('canvas');
  pattern.width = 256;
  pattern.height = 128;
  const p = pattern.getContext('2d')!;
  p.fillStyle = style.banner;
  p.fillRect(0, 0, 256, 128);
  p.fillStyle = style.patternColour;
  if (style.pattern === 'dots') {
    for (let row = 0; row < 3; row += 1)
      for (let col = 0; col < 5; col += 1) {
        p.beginPath();
        p.arc(
          col * 56 + (row % 2) * 28 + 14,
          row * 44 + 20,
          13,
          0,
          Math.PI * 2,
        );
        p.fill();
      }
  } else if (style.pattern === 'chevrons') {
    for (let c = -1; c < 5; c += 1) {
      const x = c * 64;
      p.beginPath();
      p.moveTo(x, 0);
      p.lineTo(x + 28, 0);
      p.lineTo(x + 60, 64);
      p.lineTo(x + 28, 128);
      p.lineTo(x, 128);
      p.lineTo(x + 32, 64);
      p.closePath();
      p.fill();
    }
  } else {
    // Two rows of chequers along the bottom, a light band along the top
    for (let c = 0; c < 16; c += 1)
      for (let r = 0; r < 2; r += 1)
        if ((c + r) % 2 === 0) p.fillRect(c * 16, 96 + r * 16, 16, 16);
    p.fillRect(0, 0, 256, 6);
  }
  const patternTexture = new THREE.CanvasTexture(pattern);
  patternTexture.colorSpace = THREE.SRGBColorSpace;
  patternTexture.wrapS = THREE.RepeatWrapping;
  patternTexture.anisotropy = 8;

  // The word, on a panel at the banner's middle
  const word = document.createElement('canvas');
  word.width = 1024;
  word.height = 256;
  const w = word.getContext('2d')!;
  w.clearRect(0, 0, 1024, 256);
  w.font = '900 168px Fredoka, Geist, sans-serif';
  w.textAlign = 'center';
  w.textBaseline = 'middle';
  const width = w.measureText(style.label).width;
  const plate = Math.min(1000, width + 120);
  w.fillStyle = style.banner;
  roundRect(w, 512 - plate / 2, 22, plate, 212, 40);
  w.fill();
  w.lineWidth = 10;
  w.strokeStyle = style.ink;
  w.stroke();
  w.fillStyle = style.ink;
  w.save();
  w.translate(512, 132);
  w.scale(Math.min(1, 900 / width), 1);
  w.fillText(style.label, 0, 0);
  w.restore();
  const wordTexture = new THREE.CanvasTexture(word);
  wordTexture.colorSpace = THREE.SRGBColorSpace;
  wordTexture.anisotropy = 8;
  return { patternTexture, wordTexture };
}

function roundRect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/**
 * The banner's face, whole: its pattern from end to end, the word on a
 * plate at the middle. `aspect` is its length over its height
 */
function bannerTexture(kind: ArchKind, aspect: number) {
  const { patternTexture, wordTexture } = bannerTextures(kind);
  const height = 256;
  const width = Math.round(height * aspect);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  const tile = patternTexture.image as HTMLCanvasElement;
  for (let x = 0; x < width; x += tile.width * (height / tile.height))
    c.drawImage(tile, x, 0, tile.width * (height / tile.height), height);
  const word = wordTexture.image as HTMLCanvasElement;
  const w = Math.min(width * 0.6, height * 4);
  c.drawImage(word, (width - w) / 2, 0, w, w / 4);
  patternTexture.dispose();
  wordTexture.dispose();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A box with rounded edges, its base at y = 0 */
function rounded(w: number, h: number, d: number, r: number) {
  const shape = new THREE.Shape();
  const x = w / 2 - r;
  const z = d / 2 - r;
  shape.moveTo(-x, -d / 2);
  shape.lineTo(x, -d / 2);
  shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -z);
  shape.lineTo(w / 2, z);
  shape.quadraticCurveTo(w / 2, d / 2, x, d / 2);
  shape.lineTo(-x, d / 2);
  shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, z);
  shape.lineTo(-w / 2, -z);
  shape.quadraticCurveTo(-w / 2, -d / 2, -x, -d / 2);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: true,
    bevelThickness: r * 0.6,
    bevelSize: r * 0.6,
    bevelSegments: 3,
    curveSegments: 4,
  });
  // Extruded along z: stood up, its base on the ground
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

/**
 * An arch over a road `span` m wide, its middle at the origin on the road,
 * the road along its local z (the beam along x)
 */
export function raceArch(span: number, kind: ArchKind): THREE.Group {
  const style = STYLE[kind];
  const group = new THREE.Group();
  group.name = `arch:${kind}`;
  const paint = (colour: number, roughness = 0.6) =>
    new THREE.MeshStandardMaterial({ color: colour, roughness });
  const pillarPaint = paint(style.body);
  const trim = paint(kind === 'kom' ? 0xd8323a : 0xf6f4ee);
  const stone = paint(0xbfb39a, 0.9);
  const clearance = 5.2;
  const bannerH = 1.5;
  const pillarW = 0.9;
  const half = span / 2 + pillarW / 2 + 0.3;
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material | THREE.Material[],
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const top = clearance + bannerH;
  for (const side of [-1, 1]) {
    const x = side * half;
    // A stone footing, the painted pillar, a band of trim, a round cap
    add(rounded(1.3, 0.35, 1.3, 0.12), stone).position.set(x, 0, 0);
    add(rounded(pillarW, top + 0.2, pillarW, 0.16), pillarPaint).position.set(
      x,
      0.35,
      0,
    );
    add(rounded(pillarW + 0.12, 0.22, pillarW + 0.12, 0.1), trim).position.set(
      x,
      top + 0.35,
      0,
    );
    const cap = add(new THREE.SphereGeometry(0.42, 16, 10), trim);
    cap.position.set(x, top + 0.95, 0);
    cap.scale.set(1, 0.85, 1);
  }
  // The banner: a thick printed board between the pillars, both faces
  const length = half * 2 - pillarW;
  const texture = bannerTexture(kind, length / bannerH);
  const face = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.75,
    // A touch of its own light: it reads in a valley's shade
    emissive: 0xffffff,
    emissiveMap: texture,
    emissiveIntensity: 0.12,
  });
  const board = new THREE.BoxGeometry(length, bannerH, 0.28);
  add(board, [
    paint(style.body),
    paint(style.body),
    paint(style.body),
    paint(style.body),
    face,
    face,
  ]).position.set(0, clearance + bannerH / 2, 0);
  // A rim round the board, in the trim's colour
  for (const y of [clearance, clearance + bannerH])
    add(rounded(length + 0.1, 0.12, 0.36, 0.05), trim).position.set(
      0,
      y - 0.06,
      0,
    );
  // Pennants on a cord under the banner, sagging a little
  const pennant = new THREE.BufferGeometry();
  pennant.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.22, 0, 0, 0.22, 0, 0, 0, -0.5, 0], 3),
  );
  pennant.computeVertexNormals();
  const colours = [
    paint(kind === 'kom' ? 0xd8323a : style.body),
    paint(style.light),
    paint(0xf2c230),
  ];
  const count = Math.floor(length / 0.62);
  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const x = -length / 2 + t * length;
    const sag = 0.35 * Math.sin(Math.PI * t);
    const material = colours[i % colours.length].clone();
    material.side = THREE.DoubleSide;
    const mesh = add(pennant, material);
    mesh.position.set(x, clearance - 0.15 - sag, 0);
  }
  // The line painted on the road, a little worn
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(span + 0.4, 0.5),
    new THREE.MeshStandardMaterial({
      color: style.light === 0xf6f4ee ? 0xf6f4ee : style.light,
      roughness: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    }),
  );
  line.rotation.x = -Math.PI / 2;
  line.position.set(0, 0.09, 0);
  line.receiveShadow = true;
  group.add(line);
  return group;
}
