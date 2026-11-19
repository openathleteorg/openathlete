import * as THREE from 'three';

/**
 * The arches over the road, as a race's are: a gantry of two pylons and a
 * beam, lit. What the arch marks shows in its colours, from afar:
 * - the top of a col (KOM): white with red polka dots, red light;
 * - a sprint: green, white chevrons running across;
 * - the start and finish: OpenAthlete's night blue, cyan and mint light,
 *   a chequered band.
 * The banner glows (the bloom catches it), its pattern scrolls; light
 * strips run up the pylons and under the beam, and a line of light lies
 * across the road below.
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
    light: number;
    body: number;
  }
> = {
  kom: {
    label: 'KOM',
    banner: '#fbf8f1',
    ink: '#d7262f',
    pattern: 'dots',
    patternColour: '#e33a42',
    light: 0xff3b47,
    body: 0x1b1c24,
  },
  sprint: {
    label: 'SPRINT',
    banner: '#17b85a',
    ink: '#ffffff',
    pattern: 'chevrons',
    patternColour: '#48e889',
    light: 0x3dff8a,
    body: 0x14241b,
  },
  start: {
    label: 'OPENATHLETE',
    banner: '#13205f',
    ink: '#ffffff',
    pattern: 'chequers',
    patternColour: '#6ec1fc',
    light: 0x6ec1fc,
    body: 0x10183f,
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

/** A light: unlit, brighter than white, so the bloom halos it */
const glow = (colour: number, power: number) =>
  new THREE.MeshBasicMaterial({
    color: new THREE.Color(colour).multiplyScalar(power),
    toneMapped: false,
  });

/**
 * An arch over a road `span` m wide, its middle at the origin on the road,
 * the road along its local z (the beam along x)
 */
export function raceArch(span: number, kind: ArchKind): THREE.Group {
  const style = STYLE[kind];
  const group = new THREE.Group();
  group.name = `arch:${kind}`;
  const body = new THREE.MeshStandardMaterial({
    color: style.body,
    roughness: 0.45,
    metalness: 0.3,
  });
  const light = glow(style.light, 2.6);
  const clearance = 5.4;
  const beamH = 1.5;
  const beamD = 0.8;
  const pylonW = 0.9;
  const pylonD = 1.0;
  const half = span / 2 + pylonW / 2 + 0.3;
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const top = clearance + beamH;
  for (const side of [-1, 1]) {
    const x = side * half;
    // The pylon, slightly tapered: a wider foot, its base plate
    const pylon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.62, top + 0.4, 4, 1),
      body,
    );
    pylon.rotation.y = Math.PI / 4;
    pylon.scale.set(pylonW / 0.9, 1, pylonD / 0.9);
    pylon.position.set(x, (top + 0.4) / 2, 0);
    group.add(pylon);
    box(1.5, 0.2, 1.5, x, 0.1, 0, body);
    // Light strips up the faces to the road, front and back
    for (const face of [-1, 1])
      box(0.1, top - 0.6, 0.06, x - side * 0.36, top / 2, face * 0.5, light);
    // A crown of light on the pylon's top
    box(1.0, 0.08, 1.1, x, top + 0.44, 0, light);
  }
  // The beam
  box(half * 2 + pylonW, beamH, beamD, 0, clearance + beamH / 2, 0, body);
  // Light along its underside and its top edges, both faces
  box(half * 2 - 0.6, 0.08, 0.5, 0, clearance - 0.02, 0, light);
  for (const face of [-1, 1]) {
    box(
      half * 2 + pylonW,
      0.07,
      0.07,
      0,
      top - 0.02,
      face * (beamD / 2),
      light,
    );
    box(
      half * 2 + pylonW,
      0.07,
      0.07,
      0,
      clearance + 0.02,
      face * (beamD / 2),
      light,
    );
  }

  // The banner, both faces: the pattern scrolling, the word over it
  const { patternTexture, wordTexture } = bannerTextures(kind);
  const length = half * 2 - 0.4;
  patternTexture.repeat.set(length / (beamH * 2) / 1.0, 1);
  // Lit from within: a dark banner glows brighter than a light one, which
  // would only blow out to white
  const lit = kind === 'kom' ? 0.95 : 1.25;
  const pattern = new THREE.MeshBasicMaterial({
    map: patternTexture,
    color: new THREE.Color(lit, lit, lit),
    toneMapped: false,
  });
  const word = new THREE.MeshBasicMaterial({
    map: wordTexture,
    transparent: true,
    color: new THREE.Color(lit, lit, lit),
    toneMapped: false,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const wordLength = Math.min(length, beamH * 1.15 * 4);
  for (const face of [-1, 1]) {
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(length, beamH * 0.84),
      pattern,
    );
    banner.position.set(0, clearance + beamH / 2, face * (beamD / 2 + 0.01));
    if (face < 0) banner.rotation.y = Math.PI;
    group.add(banner);
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(wordLength, wordLength / 4),
      word,
    );
    label.position.set(0, clearance + beamH / 2, face * (beamD / 2 + 0.02));
    if (face < 0) label.rotation.y = Math.PI;
    group.add(label);
  }
  // The pattern runs across, as on a race's LED boards
  const start = performance.now();
  const scroller = group.children.find(
    (child) => (child as THREE.Mesh).material === pattern,
  );
  if (scroller)
    scroller.onBeforeRender = () => {
      patternTexture.offset.x = -((performance.now() - start) / 4000) % 1;
    };

  // The line across the road, lit
  const lineMaterial = glow(style.light, 1.6);
  // Over the tarmac drawn at the same height
  lineMaterial.polygonOffset = true;
  lineMaterial.polygonOffsetFactor = -6;
  lineMaterial.polygonOffsetUnits = -6;
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(span + 0.4, 0.6),
    lineMaterial,
  );
  line.rotation.x = -Math.PI / 2;
  line.position.set(0, 0.09, 0);
  group.add(line);
  return group;
}
