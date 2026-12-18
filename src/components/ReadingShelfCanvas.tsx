import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BookRecord, LampMode } from '../types/books';
import { COMPANION_BOOK_COVERS } from '../data/books';
import {
  PLATTER_WORLD_POS,
  SLEEVE_PULLOUT_Z,
  computeDragArcProgress,
  computeListeningCameraPose,
  computeSafeSleeveRotation,
  computeShelfCameraPose,
  evaluateIntroStep,
  isOverTurntableDropZone,
  sampleTurntableFlightPose,
  type IntroStep,
} from '../scene/cameraChoreography';
import {
  buildAkariLamp,
  buildDeskProps,
  buildShelfStructure,
  buildTurntable,
} from '../scene/shelfModels';
import {
  createCardboardEdgeTexture,
  createMicroGrainTexture,
  createRealBookSleeveTexture,
  createVinylDiscTexture,
  createVinylGrooveBumpTexture,
} from '../scene/shelfTextures';
import { analogAudio } from '../utils/analogAudio';

export type SceneMode = 'intro' | 'shelf' | 'loading' | 'listening';

interface ReadingShelfCanvasProps {
  books: BookRecord[];
  activeBook: BookRecord;
  sceneMode: SceneMode;
  isPlaying: boolean;
  progress: number; // 0..1
  playbackRate: number;
  lampMode: LampMode;
  isExporting1080p: boolean;
  introReplayToken: number;
  onFrameRendered?: (webglCanvas: HTMLCanvasElement, dt: number) => void;
  onIntroFinished: () => void;
  onIntroInterrupted: () => void;
  onSelectBook: (book: BookRecord) => void;
  onLoadBookToTurntable: (book: BookRecord, fromUserGesture: boolean) => void;
  onTogglePlay: () => void;
  onToggleLamp: () => void;
  onReturnToShelf: () => void;
}

interface VinylSlot {
  id: string;
  book: BookRecord | null;
  slotIndex: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  sleeveGroup: THREE.Group;
  discGroup: THREE.Group;
  discSpinMesh: THREE.Mesh;
  hitMesh: THREE.Mesh;
  sleeveZ: number;
  sleeveY: number;
  sleeveRotY: number;
  discPeek: number;
  mode: 'sleeve' | 'dragging' | 'flying' | 'platter' | 'returning';
  flyT: number;
  flyStart: [number, number, number];
}

// Pre-allocated scratch math helpers (zero per-frame allocations)
const _mouse = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -PLATTER_WORLD_POS[1]);
const _planeHit = new THREE.Vector3();
const _camPosTarget = new THREE.Vector3();
const _camLookCurrent = new THREE.Vector3(0.01, 0.295, 0.02);
const _camLookTarget = new THREE.Vector3(0.01, 0.295, 0.02);
const _worldPos = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _euler = new THREE.Euler();

// Map our 4 featured book commentary vinyls into prominent right-of-center slots in the 16-record lower shelf
const FEATURED_SLOT_INDICES = [13, 10, 7, 4];

function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return false;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export function ReadingShelfCanvas({
  books,
  activeBook,
  sceneMode,
  isPlaying,
  progress,
  playbackRate,
  lampMode,
  isExporting1080p,
  introReplayToken,
  onFrameRendered,
  onIntroFinished,
  onIntroInterrupted,
  onSelectBook,
  onLoadBookToTurntable,
  onTogglePlay,
  onToggleLamp,
  onReturnToShelf,
}: ReadingShelfCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [introStepState, setIntroStepState] = useState<IntroStep>('overview');

  // Store latest React props & callbacks in refs so the Three.js scene mounts ONCE and never resets
  const propsRef = useRef({
    books,
    activeBook,
    sceneMode,
    isPlaying,
    progress,
    playbackRate,
    lampMode,
    isExporting1080p,
    onFrameRendered,
    onIntroFinished,
    onIntroInterrupted,
    onSelectBook,
    onLoadBookToTurntable,
    onTogglePlay,
    onToggleLamp,
    onReturnToShelf,
  });
  propsRef.current = {
    books,
    activeBook,
    sceneMode,
    isPlaying,
    progress,
    playbackRate,
    lampMode,
    isExporting1080p,
    onFrameRendered,
    onIntroFinished,
    onIntroInterrupted,
    onSelectBook,
    onLoadBookToTurntable,
    onTogglePlay,
    onToggleLamp,
    onReturnToShelf,
  };

  const sceneControlRef = useRef<{
    triggerPlayBook: (bookId: string, fromUserGesture: boolean) => void;
    returnToShelf: () => void;
    restartIntro: () => void;
    syncExportResolution: (exporting: boolean) => void;
  } | null>(null);

  // Sync mode changes cleanly to 3D scene
  useEffect(() => {
    if (sceneMode === 'shelf') {
      sceneControlRef.current?.returnToShelf();
    } else if (sceneMode === 'listening') {
      sceneControlRef.current?.triggerPlayBook(activeBook.id, false);
    }
  }, [sceneMode, activeBook.id]);

  // Replay opening choreography from t=0 (used when starting 1080p full video export)
  useEffect(() => {
    if (introReplayToken > 0) {
      sceneControlRef.current?.restartIntro();
    }
  }, [introReplayToken]);

  // Switch WebGL backing buffer cleanly to native 1920x1080 during video export
  useEffect(() => {
    sceneControlRef.current?.syncExportResolution(isExporting1080p);
  }, [isExporting1080p]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const urlParams = new URLSearchParams(window.location.search);
    const isFastExport = urlParams.get('fastExport') === '1';
    const isOfflineRender = urlParams.get('offline') === '1' || isFastExport;
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
      preserveDrawingBuffer: isFastExport,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.84;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const initW = container.clientWidth || window.innerWidth;
    const initH = container.clientHeight || window.innerHeight;
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.objectFit = 'contain';
    renderer.domElement.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    const darkBg = new THREE.Color(0x131314);
    const lightBg = new THREE.Color(0xe8e4db);
    const darkPlankTint = new THREE.Color(0xffffff);
    const lightPlankTint = new THREE.Color(0xcfcbc3);
    scene.background = (propsRef.current.lampMode === 'dark' ? darkBg : lightBg).clone();
    scene.fog = new THREE.FogExp2(scene.background.getHex(), 0.036);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.42;
    pmremGenerator.dispose();

    const initPose =
      propsRef.current.sceneMode === 'listening'
        ? computeListeningCameraPose(initW / initH)
        : computeShelfCameraPose(initW / initH);
    const camera = new THREE.PerspectiveCamera(initPose.fov, initW / initH, 0.05, 40);
    camera.position.set(...initPose.pos);
    _camLookCurrent.set(...initPose.target);
    camera.lookAt(_camLookCurrent);

    const hemiLight = new THREE.HemisphereLight(0xd4dfee, 0x261f19, 0.34);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffeed6, 0.92);
    keyLight.position.set(1.55, 2.75, 1.95);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -1.1;
    keyLight.shadow.camera.right = 1.1;
    keyLight.shadow.camera.top = 1.1;
    keyLight.shadow.camera.bottom = -1.1;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 8;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.012;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xb6cae6, 0.32);
    rimLight.position.set(-1.9, 1.65, -1.55);
    scene.add(rimLight);

    const shelfRig = buildShelfStructure(maxAnisotropy);
    scene.add(shelfRig.root);

    const deskProps = buildDeskProps(maxAnisotropy);
    scene.add(deskProps);

    const turntableRig = buildTurntable(maxAnisotropy);
    scene.add(turntableRig.root);

    const lampRig = buildAkariLamp();
    scene.add(lampRig.root);

    // Shared high-craft PBR textures for all 16 vinyl sleeves & glossy grooved LP discs
    const disposableTextures: THREE.Texture[] = [];
    const cardboardGrain = createMicroGrainTexture(24, 3, 3);
    const cardboardEdgeTex = createCardboardEdgeTexture();
    const grooveBumpTex = createVinylGrooveBumpTexture(maxAnisotropy);
    disposableTextures.push(cardboardGrain, cardboardEdgeTex, grooveBumpTex);

    const sleeveGeo = new THREE.BoxGeometry(0.011, 0.312, 0.312);
    const discGeo = new THREE.CylinderGeometry(0.1445, 0.1445, 0.0024, 64);
    const discRimMat = new THREE.MeshStandardMaterial({
      color: 0x161618,
      roughness: 0.25,
      metalness: 0.28,
    });
    const openEdgeMat = new THREE.MeshStandardMaterial({
      map: cardboardEdgeTex,
      roughness: 0.85,
      metalness: 0.02,
    });

    const vinylSlots: VinylSlot[] = [];
    const interactables: THREE.Object3D[] = [turntableRig.hitTarget, lampRig.hitTarget];

    const totalSlots = 16;
    const startX = -0.565;
    const spacing = 0.0415;
    const shelfBottomTopY = 0.0625;
    let companionCounter = 0;
    let coversSettledCount = 0;
    let resolveCoversReady: (() => void) | null = null;
    const coversReadyPromise = new Promise<void>((resolve) => {
      resolveCoversReady = resolve;
    });
    const markCoverSettled = () => {
      coversSettledCount += 1;
      if (coversSettledCount >= totalSlots) {
        resolveCoversReady?.();
      }
    };

    for (let i = 0; i < totalSlots; i++) {
      const featuredIdx = FEATURED_SLOT_INDICES.indexOf(i);
      const book = featuredIdx !== -1 ? propsRef.current.books[featuredIdx] ?? null : null;
      const companionMeta =
        COMPANION_BOOK_COVERS[companionCounter % COMPANION_BOOK_COVERS.length];
      if (!book) companionCounter += 1;

      const coverUrl = book ? book.coverImage : companionMeta.coverImage;
      const spineHex = book ? book.spineColor : companionMeta.spineColor;
      const labelBg = book ? book.labelBg : companionMeta.labelBg;
      const accentHex = book ? book.accentColor : companionMeta.accentColor;

      const sleeveGroup = new THREE.Group();
      const bx = startX + i * spacing;
      const by = shelfBottomTopY + 0.156;
      const bz = 0.01;
      sleeveGroup.position.set(bx, by, bz);

      const spineMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(spineHex),
        bumpMap: cardboardGrain,
        bumpScale: 0.0008,
        roughness: 0.74,
        metalness: 0.04,
      });

      const faceMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(spineHex),
        bumpMap: cardboardGrain,
        bumpScale: 0.0007,
        roughness: 0.62,
        metalness: 0.02,
        clearcoat: 0.1,
        clearcoatRoughness: 0.52,
      });

      // Box faces: +x (front cover facing right), -x (back cover), +y, -y, +z (spine facing viewer), -z (open pocket mouth)
      // Note: when pulled out and rotated -0.45 around Y, +x face turns cleanly toward the camera!
      const sleeveMesh = new THREE.Mesh(sleeveGeo, [
        faceMat,
        faceMat,
        spineMat,
        spineMat,
        spineMat,
        openEdgeMat,
      ]);
      sleeveMesh.castShadow = true;
      sleeveMesh.receiveShadow = true;
      sleeveGroup.add(sleeveMesh);

      // Hitbox slightly wider on X for effortless pointer hover/drag targeting
      const hitMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.036, 0.32, 0.33),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitMesh.userData = { kind: 'vinyl', slotIndex: i };
      sleeveGroup.add(hitMesh);
      interactables.push(hitMesh);

      // Inner 12-inch vinyl LP disc with glossy clearcoat + concentric micro-groove bumpMap
      const initDiscTex = createVinylDiscTexture(
        labelBg,
        accentHex,
        book ? book.title : '',
        book ? book.catalogNo : '',
        null,
        maxAnisotropy
      );
      disposableTextures.push(initDiscTex);

      const discTopMat = new THREE.MeshPhysicalMaterial({
        map: initDiscTex,
        bumpMap: grooveBumpTex,
        bumpScale: 0.00025,
        color: 0xffffff,
        roughness: 0.34,
        metalness: 0.08,
        clearcoat: 0.3,
        clearcoatRoughness: 0.38,
      });
      const discSpinMesh = new THREE.Mesh(discGeo, [discRimMat, discTopMat, discTopMat]);
      discSpinMesh.castShadow = true;
      discSpinMesh.receiveShadow = true;

      const discGroup = new THREE.Group();
      discGroup.rotation.z = Math.PI / 2;
      discGroup.position.set(0, 0, 0);
      discGroup.visible = false;
      discGroup.add(discSpinMesh);
      sleeveGroup.add(discGroup);

      scene.add(sleeveGroup);

      const slot: VinylSlot = {
        id: book ? book.id : `companion-${i}`,
        book,
        slotIndex: i,
        baseX: bx,
        baseY: by,
        baseZ: bz,
        sleeveGroup,
        discGroup,
        discSpinMesh,
        hitMesh,
        sleeveZ: bz,
        sleeveY: by,
        sleeveRotY: 0,
        discPeek: 0,
        mode: 'sleeve',
        flyT: 0,
        flyStart: [bx, by, bz],
      };
      vinylSlots.push(slot);

      // Load the REAL published book cover onto ALL 16 sleeves & center LP labels!
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const coverTex = createRealBookSleeveTexture(img, spineHex, maxAnisotropy);
        disposableTextures.push(coverTex);
        faceMat.color.setHex(0xffffff);
        faceMat.map = coverTex;
        faceMat.needsUpdate = true;

        const labelDiscTex = createVinylDiscTexture(
          labelBg,
          accentHex,
          book ? book.title : '',
          book ? book.catalogNo : '',
          img,
          maxAnisotropy
        );
        disposableTextures.push(labelDiscTex);
        discTopMat.map = labelDiscTex;
        discTopMat.needsUpdate = true;
        markCoverSettled();
      };
      img.onerror = () => {
        markCoverSettled();
      };
      img.src = coverUrl;
    }

    // Mutable 3D loop state (zero per-frame React re-renders)
    let hoveredSlot: VinylSlot | null = null;
    let selectedSlot: VinylSlot | null = null;
    let draggingSlot: VinylSlot | null = null;
    let pointerDownSlot: VinylSlot | null = null;
    let pointerDownPos = { x: 0, y: 0 };
    let overDropZone = false;
    let activePlatterSlot: VinylSlot | null = null;

    // Opening choreography state
    let introElapsed = 0;
    let lastIntroStep: IntroStep = 'overview';
    let introArcInitialized = false;
    let introStartPos: [number, number, number] = [0, 0, 0];
    let introFinishedDispatched = false;

    const getFeaturedSlot = (bookId?: string): VinylSlot => {
      const targetId = bookId ?? propsRef.current.activeBook.id;
      return (
        vinylSlots.find((s) => s.book?.id === targetId) ??
        vinylSlots[FEATURED_SLOT_INDICES[0]]
      );
    };
    let featuredSlot = getFeaturedSlot();

    function detachDiscToScene(slot: VinylSlot) {
      slot.discGroup.visible = true;
      if (slot.discGroup.parent !== scene) {
        scene.attach(slot.discGroup);
      }
    }

    function attachDiscToSleeve(slot: VinylSlot) {
      if (slot.discGroup.parent !== slot.sleeveGroup) {
        slot.sleeveGroup.add(slot.discGroup);
        slot.discGroup.position.set(0, 0, 0);
        slot.discGroup.rotation.set(0, 0, Math.PI / 2);
        slot.discGroup.visible = false;
      }
    }

    function seatSlotOnPlatterImmediate(slot: VinylSlot) {
      if (activePlatterSlot === slot && slot.mode === 'platter') {
        return;
      }
      if (activePlatterSlot && activePlatterSlot !== slot) {
        activePlatterSlot.mode = 'sleeve';
        attachDiscToSleeve(activePlatterSlot);
      }
      detachDiscToScene(slot);
      slot.mode = 'platter';
      slot.discGroup.position.set(...PLATTER_WORLD_POS);
      slot.discGroup.rotation.set(0, 0, 0);
      activePlatterSlot = slot;
    }

    function startFlySlotToTurntable(slot: VinylSlot, fromUserGesture: boolean) {
      if (activePlatterSlot && activePlatterSlot !== slot) {
        activePlatterSlot.mode = 'returning';
      }
      detachDiscToScene(slot);
      slot.discGroup.getWorldPosition(_worldPos);
      slot.flyStart = [_worldPos.x, _worldPos.y, _worldPos.z];
      slot.flyT = 0;
      slot.mode = 'flying';
      activePlatterSlot = slot;
      selectedSlot = null;
      overDropZone = false;

      if (fromUserGesture) {
        analogAudio.playSleeveSlide();
      }

      const targetBook = slot.book ?? propsRef.current.books[0];
      propsRef.current.onLoadBookToTurntable(targetBook, fromUserGesture);
    }

    if (propsRef.current.sceneMode === 'listening' && featuredSlot) {
      seatSlotOnPlatterImmediate(featuredSlot);
    }

    let exportAspect = 16 / 9;

    function updateRendererSize(force1080p: boolean) {
      if (!mountRef.current) return;
      if (force1080p) {
        renderer.setPixelRatio(1);
        renderer.setSize(1920, 1080, false);
        camera.aspect = 1920 / 1080;
        camera.updateProjectionMatrix();
      } else {
        const w = mountRef.current.clientWidth || window.innerWidth;
        const h = mountRef.current.clientHeight || window.innerHeight;
        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
    }

    sceneControlRef.current = {
      triggerPlayBook(bookId: string, fromUserGesture: boolean) {
        const slot = vinylSlots.find((s) => s.book?.id === bookId) ?? featuredSlot;
        if (!slot) return;
        if (propsRef.current.sceneMode === 'listening' && !fromUserGesture) {
          seatSlotOnPlatterImmediate(slot);
        } else {
          startFlySlotToTurntable(slot, fromUserGesture);
        }
      },
      returnToShelf() {
        if (activePlatterSlot) {
          activePlatterSlot.mode = 'returning';
          activePlatterSlot = null;
        }
        selectedSlot = null;
        draggingSlot = null;
        overDropZone = false;
      },
      restartIntro() {
        featuredSlot = getFeaturedSlot();
        // Cleanly reset all sleeves, vinyls, and camera to overview t=0 for complete 1080p export
        vinylSlots.forEach((slot) => {
          slot.mode = 'sleeve';
          attachDiscToSleeve(slot);
          slot.sleeveZ = slot.baseZ;
          slot.sleeveY = slot.baseY;
          slot.sleeveRotY = 0;
          slot.discPeek = 0;
          slot.sleeveGroup.position.set(slot.baseX, slot.baseY, slot.baseZ);
          slot.sleeveGroup.rotation.y = 0;
        });
        activePlatterSlot = null;
        hoveredSlot = null;
        selectedSlot = null;
        draggingSlot = null;
        overDropZone = false;
        introElapsed = 0;
        lastIntroStep = 'overview';
        introArcInitialized = false;
        introFinishedDispatched = false;
        setIntroStepState('overview');

        const pose = computeShelfCameraPose(camera.aspect);
        camera.position.set(...pose.pos);
        _camLookCurrent.set(...pose.target);
        camera.fov = pose.fov;
        camera.updateProjectionMatrix();
        camera.lookAt(_camLookCurrent);
      },
      syncExportResolution(exporting: boolean) {
        updateRendererSize(exporting);
      },
    };

    function setNdcFromEvent(e: PointerEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      _mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    }

    let lastHoverCheck = 0;

    function onPointerMove(e: PointerEvent) {
      setNdcFromEvent(e);

      if (pointerDownSlot && !draggingSlot) {
        const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
        if (dist > 8) {
          draggingSlot = pointerDownSlot;
          draggingSlot.mode = 'dragging';
          detachDiscToScene(draggingSlot);
          analogAudio.playSleeveSlide();
          renderer.domElement.style.cursor = 'grabbing';
        }
      }

      if (draggingSlot) {
        _raycaster.setFromCamera(_mouse, camera);
        const directTurntableHit = _raycaster.intersectObject(turntableRig.hitTarget, false).length > 0;
        if (_raycaster.ray.intersectPlane(_dragPlane, _planeHit)) {
          const clampedX = THREE.MathUtils.clamp(_planeHit.x, -0.75, 0.78);
          const clampedZ = THREE.MathUtils.clamp(_planeHit.z, -0.38, 0.45);
          overDropZone = directTurntableHit || isOverTurntableDropZone(clampedX, clampedZ);

          const targetX = overDropZone ? THREE.MathUtils.lerp(clampedX, PLATTER_WORLD_POS[0], 0.6) : clampedX;
          const targetZ = overDropZone ? THREE.MathUtils.lerp(clampedZ, PLATTER_WORLD_POS[2], 0.6) : clampedZ;
          const targetY = overDropZone ? PLATTER_WORLD_POS[1] + 0.045 : PLATTER_WORLD_POS[1] + 0.075;

          draggingSlot.discGroup.position.set(targetX, targetY, targetZ);
        } else if (directTurntableHit) {
          overDropZone = true;
          draggingSlot.discGroup.position.set(
            PLATTER_WORLD_POS[0],
            PLATTER_WORLD_POS[1] + 0.045,
            PLATTER_WORLD_POS[2]
          );
        }
        return;
      }

      const now = performance.now();
      if (now - lastHoverCheck < 38) return;
      lastHoverCheck = now;

      _raycaster.setFromCamera(_mouse, camera);
      const hits = _raycaster.intersectObjects(interactables, false);

      if (propsRef.current.sceneMode === 'listening') {
        const hitInteractive = hits.some(
          (h) => h.object.userData.kind === 'turntable' || h.object.userData.kind === 'lamp'
        );
        renderer.domElement.style.cursor = hitInteractive ? 'pointer' : 'default';
        return;
      }

      if (propsRef.current.sceneMode !== 'shelf') {
        renderer.domElement.style.cursor = 'default';
        return;
      }

      if (hits.length > 0) {
        const data = hits[0].object.userData;
        if (data.kind === 'vinyl') {
          hoveredSlot = vinylSlots[data.slotIndex];
          renderer.domElement.style.cursor = 'grab';
        } else if (data.kind === 'turntable' || data.kind === 'lamp') {
          hoveredSlot = null;
          renderer.domElement.style.cursor = 'pointer';
        }
      } else {
        hoveredSlot = null;
        renderer.domElement.style.cursor = 'default';
      }
    }

    function onPointerDown(e: PointerEvent) {
      setNdcFromEvent(e);
      _raycaster.setFromCamera(_mouse, camera);
      const hits = _raycaster.intersectObjects(interactables, false);

      if (propsRef.current.sceneMode === 'intro') {
        if (hits.length > 0) {
          propsRef.current.onIntroInterrupted();
          if (featuredSlot && featuredSlot.mode !== 'sleeve') {
            featuredSlot.mode = 'sleeve';
            attachDiscToSleeve(featuredSlot);
          }
        } else {
          return;
        }
      }

      if (propsRef.current.sceneMode === 'listening') {
        if (hits.some((h) => h.object.userData.kind === 'turntable')) {
          propsRef.current.onTogglePlay();
        } else if (hits.some((h) => h.object.userData.kind === 'lamp')) {
          propsRef.current.onToggleLamp();
        }
        return;
      }

      if (hits.length === 0) {
        selectedSlot = null;
        return;
      }

      const data = hits[0].object.userData;
      if (data.kind === 'lamp') {
        propsRef.current.onToggleLamp();
        return;
      }

      if (data.kind === 'turntable') {
        if (selectedSlot) {
          startFlySlotToTurntable(selectedSlot, true);
        } else if (featuredSlot) {
          startFlySlotToTurntable(featuredSlot, true);
        }
        return;
      }

      if (data.kind === 'vinyl') {
        const slot = vinylSlots[data.slotIndex];
        pointerDownSlot = slot;
        pointerDownPos = { x: e.clientX, y: e.clientY };
        renderer.domElement.setPointerCapture?.(e.pointerId);
      }
    }

    function onPointerUp(e: PointerEvent) {
      if (renderer.domElement.hasPointerCapture?.(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }

      if (draggingSlot) {
        const dropped = draggingSlot;
        draggingSlot = null;
        pointerDownSlot = null;
        renderer.domElement.style.cursor = 'default';

        setNdcFromEvent(e);
        _raycaster.setFromCamera(_mouse, camera);
        const directHit = _raycaster.intersectObject(turntableRig.hitTarget, false).length > 0;
        const planeHitOk =
          _raycaster.ray.intersectPlane(_dragPlane, _planeHit) &&
          isOverTurntableDropZone(_planeHit.x, _planeHit.z);

        if (overDropZone || directHit || planeHitOk) {
          startFlySlotToTurntable(dropped, true);
        } else {
          dropped.mode = 'returning';
          overDropZone = false;
        }
        return;
      }

      if (pointerDownSlot) {
        const clickedSlot = pointerDownSlot;
        pointerDownSlot = null;

        // First click pulls the ENTIRE sleeve cleanly out in front of the shelf;
        // Second click on the pulled-out sleeve slides the vinyl LP onto the turntable!
        if (selectedSlot === clickedSlot) {
          startFlySlotToTurntable(clickedSlot, true);
        } else {
          selectedSlot = clickedSlot;
          analogAudio.playSleeveSlide();
          const targetBook = clickedSlot.book ?? propsRef.current.books[0];
          propsRef.current.onSelectBook(targetBook);
        }
      }
    }

    function onDoubleClick(e: MouseEvent) {
      if (propsRef.current.sceneMode !== 'listening') return;
      const rect = renderer.domElement.getBoundingClientRect();
      _mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_mouse, camera);
      const hits = _raycaster.intersectObjects(interactables, false);
      // Double-click empty dark backdrop to return cleanly to the full 3D shelf
      if (hits.length === 0) {
        propsRef.current.onReturnToShelf();
      }
    }

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('pointerup', onPointerUp);

    const handleResize = () => {
      if (!propsRef.current.isExporting1080p) {
        updateRendererSize(false);
      }
    };
    window.addEventListener('resize', handleResize);

    const onContextLost = (ev: Event) => ev.preventDefault();
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let tonearmYaw = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 75);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    interface DeterministicStepOpts {
      sceneMode?: SceneMode;
      isPlaying?: boolean;
      progress?: number;
      platterOmega?: number;
      force1080p?: boolean;
      skipRender?: boolean;
    }

    function stepAndRender(fixedDt?: number, opts?: DeterministicStepOpts) {
      if (disposed) return;
      const now = performance.now();
      const dt =
        typeof fixedDt === 'number' && Number.isFinite(fixedDt)
          ? Math.max(0.0001, fixedDt)
          : Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const cur = propsRef.current;
      const effSceneMode = opts?.sceneMode ?? cur.sceneMode;
      const effIsPlaying = opts?.isPlaying ?? cur.isPlaying;
      const effProgress = opts?.progress ?? cur.progress;
      const effExporting = opts?.force1080p ?? cur.isExporting1080p;
      const omega = opts?.platterOmega ?? 1.05 * cur.playbackRate;
      const isDarkRoom = cur.lampMode === 'dark';

      // 1. Damp studio atmosphere & Akari warm lantern glow
      const targetBg = isDarkRoom ? darkBg : lightBg;
      (scene.background as THREE.Color).lerp(targetBg, 1 - Math.exp(-5 * dt));
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(scene.background as THREE.Color);
      }
      lampRig.pointLight.intensity = THREE.MathUtils.damp(
        lampRig.pointLight.intensity,
        isDarkRoom ? 0.85 : 0.18,
        5,
        dt
      );
      lampRig.shadeMat.emissiveIntensity = THREE.MathUtils.damp(
        lampRig.shadeMat.emissiveIntensity,
        isDarkRoom ? 0.96 : 0.18,
        5,
        dt
      );
      hemiLight.intensity = THREE.MathUtils.damp(
        hemiLight.intensity,
        isDarkRoom ? 0.34 : 0.92,
        5,
        dt
      );
      const targetPlankTint = isDarkRoom ? darkPlankTint : lightPlankTint;
      const plankLerp = 1 - Math.exp(-5 * dt);
      shelfRig.plankMaterials.forEach((m) => {
        m.color.lerp(targetPlankTint, plankLerp);
      });

      // 2. Drive cinematic opening choreography:
      // overview -> hover -> FULL pull-out in front of shelf -> vinyl slides out & arcs onto turntable -> camera push-in
      let introStep: IntroStep = 'listening';
      let wantsCameraPushIn = effSceneMode === 'listening' || effSceneMode === 'loading';

      if (effSceneMode === 'intro' && featuredSlot) {
        introElapsed += dt;
        introStep = evaluateIntroStep(introElapsed);
        if (introStep !== lastIntroStep) {
          lastIntroStep = introStep;
          if (!isFastExport) {
            setIntroStepState(introStep);
          }
        }

        if (introStep === 'hover-sweep') {
          const fi = vinylSlots.indexOf(featuredSlot);
          const seqIndices =
            fi >= 3
              ? [fi - 3, fi - 2, fi - 1, fi]
              : [fi + 3, fi + 2, fi + 1, fi];
          const sweepT = Math.max(0, Math.min(0.9999, (introElapsed - 0.35) / (2.05 - 0.35)));
          const stepIdx = Math.min(3, Math.floor(sweepT * 4));
          hoveredSlot = vinylSlots[seqIndices[stepIdx]] ?? featuredSlot;
        } else if (introStep === 'select-pull') {
          hoveredSlot = featuredSlot;
          selectedSlot = featuredSlot;
        } else if (introStep === 'drag-to-turntable') {
          hoveredSlot = null;
          const arcT = computeDragArcProgress(introElapsed);
          selectedSlot = arcT < 0.22 ? featuredSlot : null;

          if (!introArcInitialized) {
            introArcInitialized = true;
            detachDiscToScene(featuredSlot);
            featuredSlot.discGroup.getWorldPosition(_worldPos);
            introStartPos = [_worldPos.x, _worldPos.y, _worldPos.z];
            featuredSlot.mode = 'dragging';
          }
          const flight = sampleTurntableFlightPose(introStartPos, PLATTER_WORLD_POS, arcT);
          featuredSlot.discGroup.position.set(flight.pos[0], flight.pos[1], flight.pos[2]);

          _euler.set(0, 0, flight.rotZ);
          featuredSlot.discGroup.quaternion.setFromEuler(_euler);
          overDropZone = arcT > 0.58 && arcT < 0.96;
        } else if (introStep === 'camera-push-in' || introStep === 'listening') {
          overDropZone = false;
          selectedSlot = null;
          if (featuredSlot.mode !== 'platter') {
            seatSlotOnPlatterImmediate(featuredSlot);
          }
          wantsCameraPushIn = true;
          if (introStep === 'listening' && !introFinishedDispatched) {
            introFinishedDispatched = true;
            if (!isFastExport) {
              cur.onIntroFinished();
            }
          }
        }
      }

      // 3. Collision-Free Sleeve Kinematics (ZERO neighbor interpenetration!)
      for (const slot of vinylSlots) {
        const isHovered = hoveredSlot === slot && effSceneMode !== 'listening';
        const isSelected = selectedSlot === slot && effSceneMode !== 'listening';

        let targetZ = slot.baseZ;
        let targetY = slot.baseY;
        let targetYawWhenClear = 0;
        let targetPeek = 0;

        if (isSelected) {
          targetZ = SLEEVE_PULLOUT_Z;
          targetY = slot.baseY + 0.055;
          targetYawWhenClear = -0.54;
          targetPeek = slot.mode === 'sleeve' && slot.sleeveZ > 0.34 ? -0.115 : 0;
        } else if (isHovered) {
          targetZ = slot.baseZ + 0.22;
          targetY = slot.baseY + 0.024;
          targetYawWhenClear = 0;
          targetPeek = 0;
        }

        const waitingToStraighten = !isSelected && Math.abs(slot.sleeveRotY) > 0.08;
        const effectiveTargetZ = waitingToStraighten ? Math.max(targetZ, 0.34) : targetZ;

        const moveDamp = isHovered ? 13.5 : 9.5;
        slot.sleeveZ = THREE.MathUtils.damp(slot.sleeveZ, effectiveTargetZ, moveDamp, dt);
        slot.sleeveY = THREE.MathUtils.damp(slot.sleeveY, targetY, moveDamp, dt);

        const safeTargetRot = computeSafeSleeveRotation(slot.sleeveZ, targetYawWhenClear);
        slot.sleeveRotY = THREE.MathUtils.damp(slot.sleeveRotY, safeTargetRot, 9.5, dt);
        slot.discPeek = THREE.MathUtils.damp(slot.discPeek, targetPeek, 8, dt);

        slot.sleeveGroup.position.set(slot.baseX, slot.sleeveY, slot.sleeveZ);
        slot.sleeveGroup.rotation.y = slot.sleeveRotY;

        if (slot.mode === 'sleeve') {
          slot.discGroup.visible = Math.abs(slot.discPeek) > 0.012;
          slot.discGroup.position.set(0, 0, slot.discPeek);
          slot.discGroup.rotation.set(0, 0, Math.PI / 2);
        } else if (slot.mode === 'dragging' && effSceneMode !== 'intro') {
          _quatA.setFromEuler(_euler.set(0, 0, 0));
          slot.discGroup.quaternion.slerp(_quatA, 1 - Math.exp(-10 * dt));
        } else if (slot.mode === 'flying') {
          slot.flyT = Math.min(1, slot.flyT + dt * 0.92);
          const flight = sampleTurntableFlightPose(slot.flyStart, PLATTER_WORLD_POS, slot.flyT);
          slot.discGroup.position.set(flight.pos[0], flight.pos[1], flight.pos[2]);
          _euler.set(0, 0, flight.rotZ);
          slot.discGroup.quaternion.setFromEuler(_euler);
          if (slot.flyT >= 1) {
            slot.mode = 'platter';
            slot.discGroup.position.set(...PLATTER_WORLD_POS);
            slot.discGroup.rotation.set(0, 0, 0);
          }
        } else if (slot.mode === 'platter') {
          slot.discGroup.position.set(...PLATTER_WORLD_POS);
          slot.discGroup.rotation.set(0, 0, 0);
          const spinning =
            (effSceneMode === 'listening' && effIsPlaying) ||
            (effSceneMode === 'intro' && introStep === 'camera-push-in') ||
            effSceneMode === 'loading';
          if (spinning) {
            slot.discSpinMesh.rotation.y -= dt * omega;
          }
        } else if (slot.mode === 'returning') {
          slot.sleeveGroup.getWorldPosition(_worldPos);
          slot.discGroup.position.lerp(_worldPos, 1 - Math.exp(-9 * dt));
          _quatB.setFromEuler(_euler.set(0, 0, Math.PI / 2));
          slot.discGroup.quaternion.slerp(_quatB, 1 - Math.exp(-9 * dt));
          if (slot.discGroup.position.distanceTo(_worldPos) < 0.015) {
            slot.mode = 'sleeve';
            attachDiscToSleeve(slot);
          }
        }
      }

      // 4. Animate Turntable platter spin, tonearm tracking, drop ring, and amber LED
      const platterSpinning =
        (effSceneMode === 'listening' && effIsPlaying) ||
        (effSceneMode === 'intro' && introStep === 'camera-push-in') ||
        effSceneMode === 'loading';

      if (platterSpinning) {
        turntableRig.platter.rotation.y -= dt * omega;
      }

      const targetArmYaw = platterSpinning
        ? 0.38 + Math.max(0, Math.min(1, effProgress)) * 0.24
        : effSceneMode === 'listening'
          ? 0.12
          : 0.0;
      tonearmYaw = THREE.MathUtils.damp(tonearmYaw, targetArmYaw, 6, dt);
      turntableRig.tonearmPivot.rotation.y = -tonearmYaw;

      const dropMat = turntableRig.dropRing.material as THREE.MeshBasicMaterial;
      dropMat.opacity = THREE.MathUtils.damp(
        dropMat.opacity,
        overDropZone ? 0.85 : draggingSlot ? 0.32 : 0,
        10,
        dt
      );
      const ledMat = turntableRig.ledMesh.material as THREE.MeshStandardMaterial;
      ledMat.emissiveIntensity = THREE.MathUtils.damp(
        ledMat.emissiveIntensity,
        platterSpinning ? 2.2 : 0.2,
        8,
        dt
      );

      // 5. Smooth 3D Camera Dolly / Push-In
      const activeAspect = effExporting
        ? exportAspect
        : (mountRef.current?.clientWidth || window.innerWidth) /
          Math.max(1, mountRef.current?.clientHeight || window.innerHeight);

      const desiredPose = wantsCameraPushIn
        ? computeListeningCameraPose(activeAspect)
        : computeShelfCameraPose(activeAspect);

      const camLambda = wantsCameraPushIn ? 3.2 : 3.8;
      _camPosTarget.set(...desiredPose.pos);
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camPosTarget.x, camLambda, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camPosTarget.y, camLambda, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camPosTarget.z, camLambda, dt);

      _camLookTarget.set(...desiredPose.target);
      _camLookCurrent.x = THREE.MathUtils.damp(_camLookCurrent.x, _camLookTarget.x, camLambda, dt);
      _camLookCurrent.y = THREE.MathUtils.damp(_camLookCurrent.y, _camLookTarget.y, camLambda, dt);
      _camLookCurrent.z = THREE.MathUtils.damp(_camLookCurrent.z, _camLookTarget.z, camLambda, dt);

      if (Math.abs(camera.fov - desiredPose.fov) > 0.02) {
        camera.fov = THREE.MathUtils.damp(camera.fov, desiredPose.fov, camLambda, dt);
        camera.updateProjectionMatrix();
      }
      camera.lookAt(_camLookCurrent);

      if (!opts?.skipRender) {
        renderer.render(scene, camera);
      }

      // Push freshly rendered WebGL frame synchronously into 1080p video exporter if recording
      if (!isFastExport) {
        cur.onFrameRendered?.(renderer.domElement, dt);
      }
    }

    function tick() {
      if (disposed) return;
      stepAndRender();
      if (isOfflineRender) {
        // Offline frame capture: no self-scheduling; host calls __tickOnce or __shelfExportCtrl.stepFrame.
      } else if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    if (isOfflineRender) {
      const win = window as unknown as {
        __tickOnce?: () => void;
        __shelfExportCtrl?: {
          isSoftwareGl: boolean;
          waitCovers: () => Promise<void>;
          reset1080p: (bookId?: string, renderScale?: number, width?: number, height?: number) => void;
          stepFrame: (dt: number, opts?: DeterministicStepOpts) => HTMLCanvasElement;
          getCanvas: () => HTMLCanvasElement;
        };
      };
      win.__tickOnce = () => tick();
      win.__shelfExportCtrl = {
        isSoftwareGl,
        waitCovers: () => coversReadyPromise,
        reset1080p: (bookId?: string, renderScale = 1, width = 1920, height = 1080) => {
          const safeScale = Math.max(0.5, Math.min(1, Number.isFinite(renderScale) ? renderScale : 1));
          const rw = Math.round(width * safeScale);
          const rh = Math.round(height * safeScale);
          renderer.setPixelRatio(1);
          exportAspect = width / height;
          renderer.setSize(rw, rh, false);
          camera.aspect = exportAspect;
          camera.updateProjectionMatrix();

          featuredSlot = getFeaturedSlot(bookId);
          vinylSlots.forEach((slot) => {
            slot.mode = 'sleeve';
            attachDiscToSleeve(slot);
            slot.sleeveZ = slot.baseZ;
            slot.sleeveY = slot.baseY;
            slot.sleeveRotY = 0;
            slot.discPeek = 0;
            slot.sleeveGroup.position.set(slot.baseX, slot.baseY, slot.baseZ);
            slot.sleeveGroup.rotation.y = 0;
          });
          activePlatterSlot = null;
          hoveredSlot = null;
          selectedSlot = null;
          draggingSlot = null;
          overDropZone = false;
          introElapsed = 0;
          lastIntroStep = 'overview';
          introArcInitialized = false;
          introFinishedDispatched = false;
          tonearmYaw = 0;
          turntableRig.tonearmPivot.rotation.y = 0;
          const pose = computeShelfCameraPose(exportAspect);
          camera.position.set(...pose.pos);
          _camLookCurrent.set(...pose.target);
          camera.fov = pose.fov;
          camera.aspect = exportAspect;
          camera.updateProjectionMatrix();
          camera.lookAt(_camLookCurrent);
          renderer.render(scene, camera);
        },
        stepFrame: (dt: number, opts?: DeterministicStepOpts) => {
          stepAndRender(dt, { ...opts, force1080p: true });
          return renderer.domElement;
        },
        getCanvas: () => renderer.domElement,
      };
      if (!isFastExport) {
        tick();
      }
    } else if (isSoftwareGl) {
      frameId = window.setTimeout(tick, 16);
    } else {
      frameId = window.requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', handleResize);
      disposableTextures.forEach((t) => t.dispose());
      envTex.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      data-testid="reading-shelf-canvas"
      data-scene-mode={sceneMode}
      data-intro-step={introStepState}
      data-playing={isPlaying ? 'true' : 'false'}
      data-exporting={isExporting1080p ? 'true' : 'false'}
      className="fixed inset-0 z-0 h-full w-full overflow-hidden select-none"
    >
      {/* Dedicated empty Three.js WebGL mount container */}
      <div ref={mountRef} className="h-full w-full" />

      {/* Screen-reader-only semantic controls (visually invisible — 100% pure immersive viewport) */}
      <ul className="sr-only" aria-label="书架黑胶唱片交互列表">
        {books.map((book) => (
          <li key={book.id}>
            <button
              type="button"
              onClick={() => sceneControlRef.current?.triggerPlayBook(book.id, true)}
            >
              播放《{book.title}》{book.author}
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={onTogglePlay}>
            {isPlaying ? '暂停黑胶唱机' : '继续播放黑胶唱机'}
          </button>
        </li>
        <li>
          <button type="button" onClick={onReturnToShelf}>
            返回书架
          </button>
        </li>
        <li>
          <button type="button" onClick={onToggleLamp}>
            切换书房暖灯
          </button>
        </li>
      </ul>
    </div>
  );
}
