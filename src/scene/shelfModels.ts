import * as THREE from 'three';
import {
  createBrushedShelfTexture,
  createContactShadowTexture,
  createHardcoverSpineTexture,
  createMicroGrainTexture,
  createPageBlockTexture,
  createPlatterMatTexture,
  createStrobeRimTexture,
  createTurntableTopDeckTexture,
  createWalnutWoodTexture,
  createWashiShadeTexture,
} from './shelfTextures';
import { TURNTABLE_WORLD_POS } from './cameraChoreography';

export interface TurntableRig {
  root: THREE.Group;
  platter: THREE.Group;
  tonearmPivot: THREE.Group;
  dropRing: THREE.Mesh;
  hitTarget: THREE.Mesh;
  ledMesh: THREE.Mesh;
}

export interface AkariLampRig {
  root: THREE.Group;
  shadeMat: THREE.MeshStandardMaterial;
  pointLight: THREE.PointLight;
  hitTarget: THREE.Mesh;
}

export interface ShelfRig {
  root: THREE.Group;
  plankMaterials: THREE.MeshPhysicalMaterial[];
}

/**
 * Helper: creates a rounded-rectangle ExtrudeGeometry lying horizontally on the XZ plane
 * with real physical chamfered bevels along all top/bottom edges so studio highlights catch smoothly.
 */
function createBeveledRectPlank(
  width: number,
  height: number,
  depth: number,
  cornerRadius: number,
  bevel = 0.0025
): THREE.BufferGeometry {
  const w = width - bevel * 2;
  const d = depth - bevel * 2;
  const r = Math.min(cornerRadius, w * 0.25, d * 0.25);
  const hw = w / 2;
  const hd = d / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const extrudeDepth = Math.max(0.002, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 8,
  });
  // Rotate so extrusion lies along +Y and center on Y = 0
  geo.rotateX(Math.PI / 2);
  geo.translate(0, extrudeDepth / 2, 0);
  return geo;
}

/**
 * Builds the precision architectural 2-tier matte dark charcoal reading shelf:
 * beveled brushed charcoal-steel planks, underside cross-rails, tubular anodized legs
 * with machined brass collar rings & knurled leveling feet, and a bent-wire LP bookend divider.
 */
export function buildShelfStructure(maxAnisotropy = 8): ShelfRig {
  const root = new THREE.Group();

  const { map: plankMap, bumpMap: plankBump } = createBrushedShelfTexture(maxAnisotropy);
  const plankMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: plankMap,
    bumpMap: plankBump,
    bumpScale: 0.0012,
    roughness: 0.56,
    metalness: 0.28,
    clearcoat: 0.08,
    clearcoatRoughness: 0.55,
  });

  const legMat = new THREE.MeshStandardMaterial({
    color: 0x1c1c1b,
    roughness: 0.34,
    metalness: 0.78,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xb9985e,
    roughness: 0.24,
    metalness: 0.92,
  });

  const width = 1.24;
  const depth = 0.38;
  const thickness = 0.015;
  const bottomY = 0.055;
  const topY = 0.43;

  // Beveled matte charcoal-anodized shelf planks
  const plankGeo = createBeveledRectPlank(width, thickness, depth, 0.008, 0.0022);
  const bottomShelf = new THREE.Mesh(plankGeo, plankMat);
  bottomShelf.position.set(0, bottomY, 0);
  bottomShelf.receiveShadow = true;
  bottomShelf.castShadow = true;
  root.add(bottomShelf);

  const topShelf = new THREE.Mesh(plankGeo, plankMat);
  topShelf.position.set(0, topY, 0);
  topShelf.receiveShadow = true;
  topShelf.castShadow = true;
  root.add(topShelf);

  // Subtle underside steel reinforcement apron rails (adds architectural realism at closeups)
  const apronGeo = new THREE.BoxGeometry(width - 0.07, 0.008, 0.008);
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x1e1e1d,
    roughness: 0.45,
    metalness: 0.65,
  });
  [
    [topY - 0.011, depth / 2 - 0.028],
    [topY - 0.011, -depth / 2 + 0.028],
    [bottomY - 0.01, depth / 2 - 0.028],
    [bottomY - 0.01, -depth / 2 + 0.028],
  ].forEach(([y, z]) => {
    const rail = new THREE.Mesh(apronGeo, apronMat);
    rail.position.set(0, y, z);
    root.add(rail);
  });

  // 4 slender brushed-black steel corner legs with machined brass collars & leveling feet
  const legGeo = new THREE.CylinderGeometry(0.0068, 0.0068, topY + 0.006, 16);
  const collarGeo = new THREE.CylinderGeometry(0.0086, 0.0086, 0.005, 16);
  const footGeo = new THREE.CylinderGeometry(0.0082, 0.009, 0.011, 16);
  const rubberPadGeo = new THREE.CylinderGeometry(0.0092, 0.0092, 0.0025, 16);
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.92 });

  const insetX = width / 2 - 0.025;
  const insetZ = depth / 2 - 0.025;
  const corners: [number, number][] = [
    [-insetX, -insetZ],
    [insetX, -insetZ],
    [-insetX, insetZ],
    [insetX, insetZ],
  ];

  corners.forEach(([x, z]) => {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(x, (topY + 0.006) / 2, z);
    leg.castShadow = true;
    root.add(leg);

    // Brass collar rings hugging underside of upper & lower shelf joints
    const topCollar = new THREE.Mesh(collarGeo, brassMat);
    topCollar.position.set(x, topY - 0.01, z);
    root.add(topCollar);

    const botCollar = new THREE.Mesh(collarGeo, brassMat);
    botCollar.position.set(x, bottomY - 0.01, z);
    root.add(botCollar);

    const foot = new THREE.Mesh(footGeo, brassMat);
    foot.position.set(x, 0.0075, z);
    root.add(foot);

    const pad = new THREE.Mesh(rubberPadGeo, rubberMat);
    pad.position.set(x, 0.00125, z);
    root.add(pad);
  });

  // Soft studio contact shadow grounding the entire shelf
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.85, 0.92),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.0008, 0.01);
  root.add(shadowPlane);

  return { root, plankMaterials: [plankMat] };
}

/**
 * Builds the high-craft Dieter Rams / Braun-inspired matte porcelain-white turntable:
 * chamfered rounded-corner plinth, dual-row machined aluminum stroboscope platter rim,
 * ribbed anti-static rubber mat, S-curved precision aluminum tonearm with gimbal yoke,
 * knurled counterweight, anti-skate dial, cueing lever, headshell finger lift, phono cartridge,
 * recessed pitch fader, technical deck markings, and rear dust-cover hinges.
 */
export function buildTurntable(maxAnisotropy = 8): TurntableRig {
  const root = new THREE.Group();
  root.position.set(...TURNTABLE_WORLD_POS);

  const { map: walnutMap, bumpMap: walnutBump } = createWalnutWoodTexture(maxAnisotropy);
  const { map: topDeckMap, bumpMap: topDeckBump } = createTurntableTopDeckTexture(maxAnisotropy);
  const fineGrain = createMicroGrainTexture(18, 6, 6);

  const walnutMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: walnutMap,
    bumpMap: walnutBump,
    bumpScale: 0.0018,
    roughness: 0.52,
    metalness: 0.04,
    clearcoat: 0.16,
    clearcoatRoughness: 0.44,
  });

  const topDeckMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: topDeckMap,
    bumpMap: topDeckBump,
    bumpScale: 0.0007,
    metalness: 0.58,
    roughness: 0.4,
    clearcoat: 0.08,
    clearcoatRoughness: 0.45,
  });

  const satinAluMat = new THREE.MeshPhysicalMaterial({
    color: 0xd0cec8,
    bumpMap: fineGrain,
    bumpScale: 0.0003,
    metalness: 0.88,
    roughness: 0.26,
    clearcoat: 0.1,
    clearcoatRoughness: 0.3,
  });

  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x222326,
    bumpMap: fineGrain,
    bumpScale: 0.0005,
    roughness: 0.42,
    metalness: 0.62,
  });

  const matteBlackMat = new THREE.MeshStandardMaterial({
    color: 0x161618,
    roughness: 0.64,
    metalness: 0.25,
  });

  const brassAccentMat = new THREE.MeshStandardMaterial({
    color: 0xc89a4c,
    metalness: 0.88,
    roughness: 0.26,
  });

  const braunYellowMat = new THREE.MeshStandardMaterial({
    color: 0xd99e32,
    roughness: 0.38,
    metalness: 0.08,
  });

  const braunRedMat = new THREE.MeshStandardMaterial({
    color: 0xb8362a,
    roughness: 0.38,
    metalness: 0.08,
  });

  const plinthGeo = createBeveledRectPlank(0.422, 0.056, 0.354, 0.007, 0.003);
  const plinth = new THREE.Mesh(plinthGeo, walnutMat);
  plinth.position.set(0, 0.038, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  const subChassis = new THREE.Mesh(
    createBeveledRectPlank(0.4, 0.012, 0.334, 0.006, 0.0018),
    matteBlackMat
  );
  subChassis.position.set(0, 0.012, 0);
  root.add(subChassis);

  const deckBezel = new THREE.Mesh(
    createBeveledRectPlank(0.404, 0.0045, 0.336, 0.004, 0.001),
    gunmetalMat
  );
  deckBezel.position.set(0, 0.0652, 0);
  root.add(deckBezel);

  const topPlateBody = new THREE.Mesh(
    createBeveledRectPlank(0.396, 0.004, 0.328, 0.003, 0.0008),
    satinAluMat
  );
  topPlateBody.position.set(0, 0.0665, 0);
  topPlateBody.receiveShadow = true;
  root.add(topPlateBody);

  const topDeckSurface = new THREE.Mesh(new THREE.PlaneGeometry(0.396, 0.328), topDeckMat);
  topDeckSurface.rotation.x = -Math.PI / 2;
  topDeckSurface.position.set(0, 0.0687, 0);
  topDeckSurface.receiveShadow = true;
  root.add(topDeckSurface);

  const footRubberMat = new THREE.MeshStandardMaterial({ color: 0x151516, roughness: 0.9 });
  [
    [-0.172, -0.138],
    [0.172, -0.138],
    [-0.172, 0.138],
    [0.172, 0.138],
  ].forEach(([fx, fz]) => {
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.0155, 0.009, 22), footRubberMat);
    foot.position.set(fx, 0.0045, fz);
    root.add(foot);

    const trimRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0184, 0.0184, 0.0024, 22),
      satinAluMat
    );
    trimRing.position.set(fx, 0.0075, fz);
    root.add(trimRing);
  });

  const wellRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.156, 0.0034, 12, 64),
    gunmetalMat
  );
  wellRing.rotation.x = Math.PI / 2;
  wellRing.position.set(-0.04, 0.0685, 0.005);
  root.add(wellRing);

  const platter = new THREE.Group();
  platter.position.set(-0.04, 0.0702, 0.005);

  const strobeRimTex = createStrobeRimTexture(maxAnisotropy);
  const platterMatTex = createPlatterMatTexture(maxAnisotropy);

  const platterSideMat = new THREE.MeshPhysicalMaterial({
    map: strobeRimTex,
    roughness: 0.28,
    metalness: 0.82,
  });
  const platterTopMat = new THREE.MeshStandardMaterial({
    map: platterMatTex,
    roughness: 0.82,
    metalness: 0.06,
  });
  const platterBottomMat = new THREE.MeshStandardMaterial({ color: 0x161617, roughness: 0.8 });

  const lowerPlatterRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1535, 0.155, 0.0042, 64),
    satinAluMat
  );
  lowerPlatterRing.position.y = 0.0018;
  platter.add(lowerPlatterRing);

  const platterBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1502, 0.153, 0.0125, 64),
    [platterSideMat, platterTopMat, platterBottomMat]
  );
  platterBody.position.y = 0.0058;
  platterBody.receiveShadow = true;
  platterBody.castShadow = true;
  platter.add(platterBody);

  const rimLip = new THREE.Mesh(
    new THREE.TorusGeometry(0.1494, 0.0016, 12, 64),
    satinAluMat
  );
  rimLip.rotation.x = Math.PI / 2;
  rimLip.position.y = 0.0122;
  platter.add(rimLip);

  const spindleCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0095, 0.0115, 0.0032, 22),
    satinAluMat
  );
  spindleCollar.position.y = 0.0102; // top stays below disc underside; poking through disc top caused center z-fight flicker
  platter.add(spindleCollar);

  const spindle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0033, 0.0037, 0.023, 18),
    satinAluMat
  );
  spindle.position.y = 0.0215;
  platter.add(spindle);

  const spindleCrown = new THREE.Mesh(new THREE.SphereGeometry(0.0033, 14, 10), satinAluMat);
  spindleCrown.position.y = 0.0328;
  platter.add(spindleCrown);

  root.add(platter);

  const dropRingMat = new THREE.MeshBasicMaterial({
    color: 0xe6ad5c,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const dropRing = new THREE.Mesh(new THREE.RingGeometry(0.154, 0.165, 64), dropRingMat);
  dropRing.rotation.x = -Math.PI / 2;
  dropRing.position.set(-0.04, 0.083, 0.005);
  root.add(dropRing);

  const basePlateOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.034, 0.037, 0.005, 32),
    gunmetalMat
  );
  basePlateOuter.position.set(0.148, 0.071, -0.115);
  root.add(basePlateOuter);

  const basePlateMid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.028, 0.008, 28),
    satinAluMat
  );
  basePlateMid.position.set(0.148, 0.075, -0.115);
  root.add(basePlateMid);

  const gimbalPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013, 0.015, 0.014, 24),
    gunmetalMat
  );
  gimbalPillar.position.set(0.148, 0.084, -0.115);
  root.add(gimbalPillar);

  const antiSkateDial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.0095, 0.0095, 22),
    gunmetalMat
  );
  antiSkateDial.position.set(0.174, 0.0735, -0.088);
  root.add(antiSkateDial);

  const antiSkateCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0072, 0.0072, 0.0022, 18),
    satinAluMat
  );
  antiSkateCap.position.set(0.174, 0.0788, -0.088);
  root.add(antiSkateCap);

  const restPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0055, 0.0072, 0.018, 16),
    gunmetalMat
  );
  restPedestal.position.set(0.145, 0.077, 0.025);
  root.add(restPedestal);

  const restCradle = new THREE.Mesh(
    new THREE.TorusGeometry(0.0054, 0.0014, 8, 14, Math.PI),
    gunmetalMat
  );
  restCradle.rotation.z = Math.PI;
  restCradle.position.set(0.145, 0.088, 0.025);
  root.add(restCradle);

  const cueLever = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0015, 0.0015, 0.029, 10),
    satinAluMat
  );
  cueLever.rotation.z = Math.PI / 2.4;
  cueLever.position.set(0.12, 0.079, -0.088);
  root.add(cueLever);

  const tonearmPivot = new THREE.Group();
  tonearmPivot.position.set(0.148, 0.094, -0.115);

  const gimbalYoke = new THREE.Mesh(
    new THREE.TorusGeometry(0.0165, 0.0028, 12, 28),
    satinAluMat
  );
  gimbalYoke.rotation.y = Math.PI / 2;
  tonearmPivot.add(gimbalYoke);

  const pivotBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0086, 0.0086, 0.024, 20),
    gunmetalMat
  );
  pivotBarrel.rotation.z = Math.PI / 2;
  tonearmPivot.add(pivotBarrel);

  [-0.013, 0.013].forEach((gx) => {
    const screwCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0042, 0.0042, 0.003, 14),
      satinAluMat
    );
    screwCap.rotation.z = Math.PI / 2;
    screwCap.position.set(gx, 0, 0);
    tonearmPivot.add(screwCap);
  });

  const rearStub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0034, 0.0034, 0.046, 14),
    satinAluMat
  );
  rearStub.rotation.x = Math.PI / 2;
  rearStub.position.set(0, 0.002, -0.022);
  tonearmPivot.add(rearStub);

  const counterweight = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0114, 0.0114, 0.023, 28),
    gunmetalMat
  );
  counterweight.rotation.x = Math.PI / 2;
  counterweight.position.set(0, 0.002, -0.032);
  tonearmPivot.add(counterweight);

  const cwScaleRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0119, 0.0119, 0.0042, 28),
    brassAccentMat
  );
  cwScaleRing.rotation.x = Math.PI / 2;
  cwScaleRing.position.set(0, 0.002, -0.02);
  tonearmPivot.add(cwScaleRing);

  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.002, 0.008),
    new THREE.Vector3(0.002, 0.002, 0.085),
    new THREE.Vector3(0.007, 0.002, 0.145),
    new THREE.Vector3(0.002, 0.001, 0.192),
    new THREE.Vector3(-0.005, 0.0005, 0.215),
  ]);
  const armTube = new THREE.Mesh(
    new THREE.TubeGeometry(armCurve, 32, 0.0029, 14, false),
    satinAluMat
  );
  armTube.castShadow = true;
  tonearmPivot.add(armTube);

  const shellCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0046, 0.0046, 0.009, 18),
    gunmetalMat
  );
  shellCollar.rotation.x = Math.PI / 2;
  shellCollar.rotation.z = 0.25;
  shellCollar.position.set(-0.004, 0.0005, 0.211);
  tonearmPivot.add(shellCollar);

  const headshellGroup = new THREE.Group();
  headshellGroup.position.set(-0.006, 0.0005, 0.223);
  headshellGroup.rotation.y = -0.32;

  const headshell = new THREE.Mesh(
    createBeveledRectPlank(0.016, 0.0052, 0.032, 0.0025, 0.0009),
    gunmetalMat
  );
  headshellGroup.add(headshell);

  [-0.0038, 0.0038].forEach((sx) => {
    const screw = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0014, 0.0014, 0.002, 12),
      satinAluMat
    );
    screw.position.set(sx, 0.0032, 0.004);
    headshellGroup.add(screw);
  });

  const liftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.007, 0.001, 0.002),
    new THREE.Vector3(0.017, 0.003, 0.006),
    new THREE.Vector3(0.022, 0.007, 0.011),
  ]);
  const fingerLift = new THREE.Mesh(
    new THREE.TubeGeometry(liftCurve, 12, 0.0009, 8, false),
    satinAluMat
  );
  headshellGroup.add(fingerLift);

  const cartridge = new THREE.Mesh(
    new THREE.BoxGeometry(0.0112, 0.0075, 0.0172),
    brassAccentMat
  );
  cartridge.position.set(0, -0.0045, 0.003);
  headshellGroup.add(cartridge);

  const stylus = new THREE.Mesh(
    new THREE.ConeGeometry(0.0018, 0.0055, 8),
    new THREE.MeshStandardMaterial({ color: 0xe6e6e8, metalness: 0.95, roughness: 0.1 })
  );
  stylus.rotation.x = Math.PI;
  stylus.position.set(0, -0.0095, 0.008);
  headshellGroup.add(stylus);

  tonearmPivot.add(headshellGroup);
  root.add(tonearmPivot);

  const buildRotaryDial = (x: number, z: number, accentMat: THREE.Material) => {
    const dial = new THREE.Group();
    dial.position.set(x, 0.0688, z);

    const baseCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0145, 0.0155, 0.0035, 28),
      gunmetalMat
    );
    baseCollar.position.y = 0.0017;
    dial.add(baseCollar);

    const knobBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0118, 0.0124, 0.0115, 28),
      gunmetalMat
    );
    knobBody.position.y = 0.008;
    knobBody.castShadow = true;
    dial.add(knobBody);

    const topCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0106, 0.0106, 0.002, 24),
      satinAluMat
    );
    topCap.position.y = 0.0142;
    dial.add(topCap);

    const indexBar = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.0024, 0.0085), accentMat);
    indexBar.position.set(0, 0.0148, -0.0045);
    dial.add(indexBar);

    return dial;
  };

  root.add(buildRotaryDial(-0.156, 0.122, braunYellowMat));
  root.add(buildRotaryDial(0.156, 0.122, braunRedMat));

  const toggleBezel = new THREE.Mesh(
    createBeveledRectPlank(0.025, 0.003, 0.017, 0.002, 0.0008),
    gunmetalMat
  );
  toggleBezel.position.set(0.104, 0.0695, 0.122);
  root.add(toggleBezel);

  const switchBtn = new THREE.Mesh(
    createBeveledRectPlank(0.02, 0.0065, 0.0125, 0.0018, 0.001),
    satinAluMat
  );
  switchBtn.position.set(0.104, 0.072, 0.122);
  switchBtn.castShadow = true;
  root.add(switchBtn);

  const ledBezel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0042, 0.0046, 0.0022, 16),
    gunmetalMat
  );
  ledBezel.position.set(0.068, 0.0694, 0.122);
  root.add(ledBezel);

  const ledMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.0028, 12, 10),
    new THREE.MeshStandardMaterial({
      color: 0xe6ad5c,
      emissive: 0xe6ad5c,
      emissiveIntensity: 0.3,
      roughness: 0.2,
    })
  );
  ledMesh.position.set(0.068, 0.0706, 0.122);
  root.add(ledMesh);

  [-0.138, 0.128].forEach((hx) => {
    const hinge = new THREE.Mesh(
      new THREE.BoxGeometry(0.026, 0.014, 0.012),
      gunmetalMat
    );
    hinge.position.set(hx, 0.069, -0.172);
    root.add(hinge);
  });

  const hitTarget = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.15, 0.38),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitTarget.position.set(0, 0.07, 0);
  hitTarget.userData = { kind: 'turntable' };
  root.add(hitTarget);

  return { root, platter, tonearmPivot, dropRing, hitTarget, ledMesh };
}

/**
 * Builds the iconic Isamu Noguchi Akari 1A tripod paper lantern:
 * handmade mulberry washi shade, physical bamboo ribs, turned brass/wood finial collars,
 * gracefully bowed spring-steel wire tripod legs, and draped braided fabric cord with inline switch.
 */
export function buildAkariLamp(): AkariLampRig {
  const root = new THREE.Group();
  root.position.set(0.36, 0.063, 0.01);

  // 1. Gourd-profile handmade mulberry washi paper shade via high-segment LatheGeometry
  const points: THREE.Vector2[] = [];
  const profileSamples = 26;
  for (let i = 0; i <= profileSamples; i++) {
    const t = i / profileSamples;
    const angle = t * Math.PI;
    // Authentic Akari 1A silhouette: slightly fuller bottom waist tapering gracefully toward top
    const radius = Math.sin(angle) * 0.076 * (1.06 - 0.18 * t);
    points.push(new THREE.Vector2(Math.max(0.009, radius), t * 0.165));
  }
  const shadeGeo = new THREE.LatheGeometry(points, 40);
  const shadeMat = new THREE.MeshStandardMaterial({
    map: createWashiShadeTexture(),
    color: 0xffe8c6,
    emissive: 0xffb259,
    emissiveIntensity: 1.2,
    roughness: 0.9,
    metalness: 0.0,
  });
  const shade = new THREE.Mesh(shadeGeo, shadeMat);
  shade.position.y = 0.078;
  root.add(shade);

  // 2. Physical delicate bamboo rib rings encircling the washi lantern
  const bambooMat = new THREE.MeshStandardMaterial({
    color: 0x9b6e3f,
    roughness: 0.72,
    metalness: 0.05,
  });
  for (let i = 1; i <= 7; i++) {
    const t = i / 8;
    const r = Math.sin(t * Math.PI) * 0.076 * (1.06 - 0.18 * t) + 0.0005;
    const rib = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0008, 6, 36), bambooMat);
    rib.rotation.x = Math.PI / 2;
    rib.position.y = 0.078 + t * 0.165;
    root.add(rib);
  }

  // Turned walnut/brass top & bottom shade collars
  const collarMat = new THREE.MeshStandardMaterial({ color: 0x26211c, roughness: 0.55 });
  const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.006, 20), collarMat);
  topCap.position.y = 0.244;
  root.add(topCap);

  const botCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.013, 0.008, 20), collarMat);
  botCollar.position.y = 0.078;
  root.add(botCollar);

  // 3. Bowed spring-steel black wire tripod legs with tiny rubber foot caps
  const wireMat = new THREE.MeshStandardMaterial({
    color: 0x161617,
    roughness: 0.35,
    metalness: 0.78,
  });
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.42;
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.014, 0.088, Math.sin(a) * 0.014),
      new THREE.Vector3(Math.cos(a) * 0.044, 0.048, Math.sin(a) * 0.044),
      new THREE.Vector3(Math.cos(a) * 0.064, 0.002, Math.sin(a) * 0.064),
    ]);
    const legMesh = new THREE.Mesh(new THREE.TubeGeometry(legCurve, 12, 0.002, 8, false), wireMat);
    root.add(legMesh);

    const footBall = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 8), wireMat);
    footBall.position.set(Math.cos(a) * 0.064, 0.0025, Math.sin(a) * 0.064);
    root.add(footBall);
  }

  // 4. Draped fabric power cord with inline rotary switch resting on the shelf
  const cordCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.082, 0),
    new THREE.Vector3(0.02, 0.032, 0.024),
    new THREE.Vector3(0.082, 0.003, 0.062),
    new THREE.Vector3(0.24, 0.003, 0.118),
    new THREE.Vector3(0.32, -0.056, 0.19),
    new THREE.Vector3(0.62, -0.056, 0.34),
  ]);
  const cordMesh = new THREE.Mesh(
    new THREE.TubeGeometry(cordCurve, 44, 0.0023, 8, false),
    wireMat
  );
  root.add(cordMesh);

  // Miniature inline switch housing on the power cord
  const inlineSwitch = new THREE.Mesh(
    createBeveledRectPlank(0.028, 0.009, 0.012, 0.003, 0.0012),
    wireMat
  );
  inlineSwitch.position.set(0.145, 0.005, 0.084);
  inlineSwitch.rotation.y = -0.34;
  root.add(inlineSwitch);

  // 5. Warm amber PointLight casting atmospheric pool across the lower dark matte shelf
  const pointLight = new THREE.PointLight(0xffbe72, 1.05, 1.25, 1.65);
  pointLight.position.set(0, 0.16, 0);
  root.add(pointLight);

  const hitTarget = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 12, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitTarget.position.y = 0.14;
  hitTarget.userData = { kind: 'lamp' };
  root.add(hitTarget);

  return { root, shadeMat, pointLight, hitTarget };
}

/**
 * Builds the ultra-detailed upper-left studio objects:
 * curved-spine cloth hardcover books with printed spine titles & striated paper page blocks,
 * linen Midori notebook with elastic closure band & silk bookmark ribbon,
 * 3 tapered fountain pens with metallic pocket clips & cap bands,
 * optical-glass Iroshizuku kon-peki ink bottle, and a Leica/Contax-inspired rangefinder camera.
 */
export function buildDeskProps(maxAnisotropy = 8): THREE.Group {
  const group = new THREE.Group();
  const shelfTopY = 0.4375;

  const clothBump = createMicroGrainTexture(34, 4, 4);
  const pageTex = createPageBlockTexture();
  const pageMat = new THREE.MeshStandardMaterial({
    map: pageTex,
    roughness: 0.92,
    metalness: 0.0,
  });

  const bookSpecs: Array<{
    title: string;
    w: number;
    h: number;
    d: number;
    bg: string;
    text: string;
    foil?: string;
    tilt?: number;
  }> = [
    { title: 'DESIGN AS ART', w: 0.025, h: 0.198, d: 0.142, bg: '#e5dfd1', text: '#242220' },
    { title: 'WABI-SABI', w: 0.021, h: 0.186, d: 0.136, bg: '#1e573a', text: '#efe6d5', foil: '#d6b16a' },
    { title: 'IN PRAISE OF SHADOWS', w: 0.023, h: 0.214, d: 0.146, bg: '#212123', text: '#ded8ca' },
    { title: 'LESS BUT BETTER', w: 0.036, h: 0.238, d: 0.158, bg: '#161618', text: '#e8d7b2', foil: '#d9a45b' },
    { title: 'THE CREATIVE ACT', w: 0.032, h: 0.228, d: 0.152, bg: '#ece7dd', text: '#201e1c' },
    { title: 'GRID SYSTEMS', w: 0.019, h: 0.172, d: 0.128, bg: '#c04f2f', text: '#f6ede0', tilt: -0.025 },
  ];

  let bx = -0.548;
  bookSpecs.forEach((spec) => {
    const bookGroup = new THREE.Group();

    const coverMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.bg),
      bumpMap: clothBump,
      bumpScale: 0.001,
      roughness: 0.78,
      metalness: 0.02,
    });

    const spineTex = createHardcoverSpineTexture(
      spec.title,
      spec.bg,
      spec.text,
      spec.foil,
      maxAnisotropy
    );
    const spineMat = new THREE.MeshStandardMaterial({
      map: spineTex,
      bumpMap: clothBump,
      bumpScale: 0.0008,
      roughness: 0.72,
      metalness: 0.05,
    });

    // Left & right hardcover boards
    const boardThick = 0.0028;
    const leftBoard = new THREE.Mesh(
      new THREE.BoxGeometry(boardThick, spec.h, spec.d),
      coverMat
    );
    leftBoard.position.x = -spec.w / 2 + boardThick / 2;
    leftBoard.castShadow = true;
    leftBoard.receiveShadow = true;
    bookGroup.add(leftBoard);

    const rightBoard = new THREE.Mesh(
      new THREE.BoxGeometry(boardThick, spec.h, spec.d),
      coverMat
    );
    rightBoard.position.x = spec.w / 2 - boardThick / 2;
    rightBoard.castShadow = true;
    rightBoard.receiveShadow = true;
    bookGroup.add(rightBoard);

    // Recessed ivory page-block core with striated paper leaf texture
    const pages = new THREE.Mesh(
      new THREE.BoxGeometry(spec.w - boardThick * 2 + 0.0004, spec.h - 0.008, spec.d - 0.006),
      pageMat
    );
    pages.position.z = -0.001;
    bookGroup.add(pages);

    // Curved front spine with printed typography facing the viewer (+Z)
    const spineMesh = new THREE.Mesh(
      new THREE.BoxGeometry(spec.w, spec.h, 0.004),
      [coverMat, coverMat, coverMat, coverMat, spineMat, coverMat]
    );
    spineMesh.position.z = spec.d / 2 - 0.001;
    bookGroup.add(spineMesh);

    bookGroup.position.set(bx + spec.w / 2, shelfTopY + spec.h / 2, 0.02);
    if (spec.tilt) bookGroup.rotation.z = spec.tilt;
    bx += spec.w + 0.0045;
    group.add(bookGroup);
  });

  // 2. Linen Midori Notebook with rounded corners, elastic closure band & silk bookmark
  const nbGroup = new THREE.Group();
  const nbCoverMat = new THREE.MeshStandardMaterial({
    color: 0xc2b38f,
    bumpMap: clothBump,
    bumpScale: 0.0014,
    roughness: 0.86,
  });
  const nbBody = new THREE.Mesh(
    createBeveledRectPlank(0.118, 0.019, 0.168, 0.005, 0.0018),
    nbCoverMat
  );
  nbBody.position.y = 0.0095;
  nbBody.castShadow = true;
  nbBody.receiveShadow = true;
  nbGroup.add(nbBody);

  // Recessed cream page block visible on the right edge
  const nbPages = new THREE.Mesh(new THREE.BoxGeometry(0.113, 0.014, 0.162), pageMat);
  nbPages.position.set(0.002, 0.0095, 0);
  nbGroup.add(nbPages);

  // Embossed ivory paper cover plaque
  const nbLabel = new THREE.Mesh(
    new THREE.BoxGeometry(0.056, 0.0014, 0.074),
    new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.9 })
  );
  nbLabel.position.set(-0.005, 0.0194, -0.008);
  nbGroup.add(nbLabel);

  // Elastic closure band hugging the right third of the notebook
  const elasticMat = new THREE.MeshStandardMaterial({ color: 0x3b352d, roughness: 0.85 });
  const elasticBand = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.0202, 0.17), elasticMat);
  elasticBand.position.set(0.041, 0.0095, 0);
  nbGroup.add(elasticBand);

  // Subtle crimson silk bookmark ribbon peeking out bottom edge
  const ribbon = new THREE.Mesh(
    new THREE.BoxGeometry(0.006, 0.0012, 0.026),
    new THREE.MeshStandardMaterial({ color: 0x9b312a, roughness: 0.5 })
  );
  ribbon.position.set(0.012, 0.003, 0.094);
  ribbon.rotation.y = 0.22;
  nbGroup.add(ribbon);

  nbGroup.position.set(-0.31, shelfTopY, 0.03);
  nbGroup.rotation.y = 0.06;
  group.add(nbGroup);

  // 3. Three Detailed Fountain Pens (tapered barrel, stepped cap, metallic trim band & pocket clip)
  const metalSilver = new THREE.MeshStandardMaterial({
    color: 0xd6d7d5,
    metalness: 0.92,
    roughness: 0.18,
  });
  const metalGold = new THREE.MeshStandardMaterial({
    color: 0xd9ad58,
    metalness: 0.92,
    roughness: 0.2,
  });

  const penSpecs = [
    { color: 0xdba534, trim: metalGold, z: -0.052, rot: -0.14 },
    { color: 0x96938c, trim: metalSilver, z: -0.01, rot: -0.08 },
    { color: 0x4f7694, trim: metalSilver, z: 0.034, rot: -0.11 },
  ];
  penSpecs.forEach((p) => {
    const penGroup = new THREE.Group();
    const resinMat = new THREE.MeshPhysicalMaterial({
      color: p.color,
      roughness: 0.22,
      metalness: 0.12,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });

    // Tapered barrel
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0038, 0.082, 16), resinMat);
    barrel.rotation.z = Math.PI / 2;
    barrel.position.x = -0.022;
    barrel.castShadow = true;
    penGroup.add(barrel);

    // Slightly thicker cap
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.0056, 0.052, 16), resinMat);
    cap.rotation.z = Math.PI / 2;
    cap.position.x = 0.041;
    cap.castShadow = true;
    penGroup.add(cap);

    // Metallic center cap band ring
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.0045, 16), p.trim);
    band.rotation.z = Math.PI / 2;
    band.position.x = 0.016;
    penGroup.add(band);

    // Sleek metallic pocket clip running along top of cap
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.0018, 0.0022), p.trim);
    clip.position.set(0.042, 0.0066, 0);
    penGroup.add(clip);

    penGroup.position.set(-0.175, shelfTopY + 0.006, p.z);
    penGroup.rotation.y = p.rot;
    group.add(penGroup);
  });

  // 4. Faceted Optical-Glass Iroshizuku Kon-Peki Ink Bottle
  const inkGroup = new THREE.Group();

  // Deep teal-cerulean liquid ink core inside the glass
  const inkLiquid = new THREE.Mesh(
    new THREE.BoxGeometry(0.043, 0.036, 0.027),
    new THREE.MeshStandardMaterial({
      color: 0x1a567d,
      roughness: 0.15,
      metalness: 0.08,
    })
  );
  inkLiquid.position.y = 0.023;
  inkGroup.add(inkLiquid);

  // Thick glossy beveled optical glass outer vessel
  const glassBottle = new THREE.Mesh(
    createBeveledRectPlank(0.054, 0.056, 0.038, 0.006, 0.003),
    new THREE.MeshPhysicalMaterial({
      color: 0x9bd2ee,
      roughness: 0.06,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.56,
    })
  );
  glassBottle.position.y = 0.028;
  glassBottle.castShadow = true;
  inkGroup.add(glassBottle);

  // Glass shoulder neck + ribbed glossy bakelite screw cap
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.015, 0.009, 18),
    new THREE.MeshPhysicalMaterial({
      color: 0xcbe5f2,
      roughness: 0.08,
      transparent: true,
      opacity: 0.65,
    })
  );
  neck.position.y = 0.059;
  inkGroup.add(neck);

  const inkCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0145, 0.0145, 0.021, 20),
    new THREE.MeshPhysicalMaterial({ color: 0x161618, roughness: 0.25, clearcoat: 0.4 })
  );
  inkCap.position.y = 0.072;
  inkGroup.add(inkCap);

  // Authentic minimalist cream Japanese label on front glass face
  const inkLabel = new THREE.Mesh(
    new THREE.BoxGeometry(0.027, 0.029, 0.0012),
    new THREE.MeshStandardMaterial({ color: 0xf6f3eb, roughness: 0.88 })
  );
  inkLabel.position.set(0, 0.028, 0.0195);
  inkGroup.add(inkLabel);

  const inkCalligraphy = new THREE.Mesh(
    new THREE.BoxGeometry(0.005, 0.016, 0.0014),
    new THREE.MeshStandardMaterial({ color: 0x1e5c84, roughness: 0.7 })
  );
  inkCalligraphy.position.set(0, 0.029, 0.0198);
  inkGroup.add(inkCalligraphy);

  inkGroup.position.set(-0.074, shelfTopY, -0.028);
  inkGroup.rotation.y = 0.08;
  group.add(inkGroup);

  // 5. Detailed Leica / Contax-Style Vintage Rangefinder Camera
  const camGroup = new THREE.Group();
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1c,
    bumpMap: clothBump,
    bumpScale: 0.0016,
    roughness: 0.72,
    metalness: 0.08,
  });
  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xd4d4cf,
    metalness: 0.92,
    roughness: 0.2,
    clearcoat: 0.2,
  });

  // Pebbled leatherette main chassis
  const camBody = new THREE.Mesh(
    createBeveledRectPlank(0.094, 0.044, 0.03, 0.005, 0.002),
    leatherMat
  );
  camBody.position.y = 0.025;
  camBody.castShadow = true;
  camGroup.add(camBody);

  // Brushed silver top deck plate & bottom baseplate
  const topPlate = new THREE.Mesh(
    createBeveledRectPlank(0.095, 0.013, 0.031, 0.005, 0.0016),
    chromeMat
  );
  topPlate.position.y = 0.052;
  camGroup.add(topPlate);

  const botPlate = new THREE.Mesh(
    createBeveledRectPlank(0.095, 0.0055, 0.031, 0.005, 0.001),
    chromeMat
  );
  botPlate.position.y = 0.0028;
  camGroup.add(botPlate);

  // Multi-ring stepped machined lens barrel + optical coated glass element
  const lensOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0185, 0.0195, 0.012, 28),
    chromeMat
  );
  lensOuter.rotation.x = Math.PI / 2;
  lensOuter.position.set(-0.008, 0.026, 0.019);
  camGroup.add(lensOuter);

  const lensRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0155, 0.0162, 0.008, 28),
    new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.4, metalness: 0.6 })
  );
  lensRing.rotation.x = Math.PI / 2;
  lensRing.position.set(-0.008, 0.026, 0.026);
  camGroup.add(lensRing);

  // Convex optical coated front glass element (iridescent anti-reflective tint)
  const lensGlass = new THREE.Mesh(
    new THREE.SphereGeometry(0.0125, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.42),
    new THREE.MeshPhysicalMaterial({
      color: 0x0e1824,
      roughness: 0.04,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      iridescence: 0.65,
      iridescenceIOR: 1.35,
    })
  );
  lensGlass.rotation.x = Math.PI / 2;
  lensGlass.position.set(-0.008, 0.026, 0.0215);
  camGroup.add(lensGlass);

  // Optical viewfinder & rangefinder glass windows on top silver plate
  const vfMat = new THREE.MeshPhysicalMaterial({
    color: 0x141a20,
    roughness: 0.06,
    metalness: 0.2,
    clearcoat: 1.0,
  });
  const viewfinder = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.008, 0.003), vfMat);
  viewfinder.position.set(0.024, 0.052, 0.015);
  camGroup.add(viewfinder);

  const rfWindow = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.006, 0.003), vfMat);
  rfWindow.position.set(0.005, 0.052, 0.015);
  camGroup.add(rfWindow);

  // Red shutter collar + chrome shutter button + speed dial
  const shutterCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0055, 0.0055, 0.0025, 16),
    new THREE.MeshStandardMaterial({ color: 0xb82e28, roughness: 0.35 })
  );
  shutterCollar.position.set(-0.03, 0.06, 0.002);
  camGroup.add(shutterCollar);

  const shutterBtn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0038, 0.0038, 0.005, 16),
    chromeMat
  );
  shutterBtn.position.set(-0.03, 0.062, 0.002);
  camGroup.add(shutterBtn);

  const speedDial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0082, 0.0082, 0.005, 20),
    new THREE.MeshStandardMaterial({ color: 0x222224, roughness: 0.35, metalness: 0.7 })
  );
  speedDial.position.set(-0.012, 0.061, -0.001);
  camGroup.add(speedDial);

  camGroup.position.set(0.032, shelfTopY, -0.018);
  camGroup.rotation.y = -0.09;
  group.add(camGroup);

  return group;
}
