import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { KitchenDesign, Materials } from "../schema/design";
import { buildKitchen, GeometryCache, type BuiltKitchen, type OpenableRuntime } from "./builder";
import { buildSceneSpec } from "./layout";
import { MaterialLibrary } from "./materials";
import { selectionBox } from "./selection";

export type ViewPreset = "perspective" | "front" | "top";

export interface ViewerOptions {
  reducedMotion?: boolean;
  /** Mensajes para lectores de pantalla (p. ej. "Puerta abierta"). */
  announce?: (message: string) => void;
  onMeasure?: (cm: number | null, points: number) => void;
  /** Con la selección activa: id del módulo o alto tocado (null si se toca fuera). */
  onSelect?: (id: string | null) => void;
}

const CM = 0.01;
/** Fondo del modo «Estudio» (degradado vertical claro) y del modo «Ambiente» (gris carbón liso). */
const STUDIO_TOP = "#F2F1EE";
const STUDIO_BOTTOM = "#DEDCD7";
const AMBIENT_BG = "#2A2C30";
/** Curva de aparición y de llegada de la cámara: cubic-bezier(.16, 1, .3, 1). */
const EASE_OUT = cubicBezier(0.16, 1, 0.3, 1);
const FADE_MS = 420;
const ACCENT = "#E9B872";
/** Normal hacia el interior de cada pared (mundo). */
const INWARD: Record<"A" | "B" | "C" | "D", [number, number]> = { A: [0, 1], B: [-1, 0], C: [0, -1], D: [1, 0] };

/**
 * Visor 3D de la cocina. Renderiza bajo demanda (solo cuando algo cambia)
 * para ahorrar batería en móvil.
 */
export class KitchenViewer {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private lib = new MaterialLibrary();
  private geo = new GeometryCache();
  private kitchen: BuiltKitchen | null = null;
  private design: KitchenDesign | null = null;
  private materials: Materials | null = null;
  private hemi = new THREE.HemisphereLight("#FFFFFF", "#DAD7D2", 0.5);
  private sun = new THREE.DirectionalLight("#FFF4E8", 2.2);
  private fill = new THREE.DirectionalLight("#F3F5FA", 0.5);
  private nightLights = new THREE.Group();
  private ground = new THREE.Group();
  private bgCanvas = document.createElement("canvas");
  private bgTex: THREE.CanvasTexture;
  private bgK = -1;
  /** `night` = modo «Ambiente» (antes «Noche»); falso = «Estudio», el modo por defecto. */
  private night = false;
  private nightK = 0;
  private frame = 0;
  private needsRender = true;
  private animating = new Set<OpenableRuntime>();
  private camTween: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number; dur: number; preset?: ViewPreset } | null = null;
  /** Vista que se mantiene encuadrada al cambiar el tamaño mientras el usuario no mueva la cámara. */
  private autoFrame: ViewPreset | null = null;
  private resizeObserver: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private pointer = { x: 0, y: 0, down: 0, id: -1 };
  private measureOn = false;
  private measurePts: THREE.Vector3[] = [];
  private measureGroup = new THREE.Group();
  private measureLabel: HTMLDivElement;
  private selectOn = false;
  private highlightId: string | null = null;
  private highlightGroup = new THREE.Group();
  private roomSize = new THREE.Vector3(4, 2.6, 3);
  private disposed = false;
  private envTex: THREE.Texture;

  constructor(
    private container: HTMLElement,
    private opts: ViewerOptions = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    const canvas = this.renderer.domElement;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Vista 3D interactiva de la cocina");
    canvas.style.touchAction = "none";
    container.appendChild(canvas);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 100);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !opts.reducedMotion;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.minDistance = 1.2;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener("change", () => this.requestRender());
    this.controls.addEventListener("start", () => (this.autoFrame = null));
    this.controls.listenToKeyEvents(container);
    this.controls.keyPanSpeed = 20;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envTex;
    // Fondo: degradado vertical en un lienzo pequeño; se redibuja al cambiar de modo.
    this.bgCanvas.width = 2;
    this.bgCanvas.height = 256;
    this.bgTex = new THREE.CanvasTexture(this.bgCanvas);
    this.bgTex.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = this.bgTex;
    this.paintBackground(0);

    this.sun.castShadow = true;
    this.fill.castShadow = true;
    this.fill.shadow.mapSize.set(1024, 1024);
    this.fill.shadow.radius = 8;
    this.fill.shadow.blurSamples = 16;
    this.fill.shadow.bias = -0.0004;
    this.fill.shadow.normalBias = 0.03;
    const isSmall = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.sun.shadow.mapSize.set(isSmall ? 1024 : 2048, isSmall ? 1024 : 2048);
    this.sun.shadow.radius = 7;
    this.sun.shadow.blurSamples = 16;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill, this.fill.target, this.ground, this.nightLights, this.measureGroup, this.highlightGroup);

    this.measureLabel = document.createElement("div");
    this.measureLabel.className = "viewer-measure-label";
    this.measureLabel.hidden = true;
    container.appendChild(this.measureLabel);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  static isSupported(): boolean {
    try {
      const c = document.createElement("canvas");
      return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
    } catch {
      return false;
    }
  }

  /* ---------- API pública ---------- */

  setDesign(design: KitchenDesign, materials: Materials = design.materials) {
    const firstTime = !this.design;
    // Comparación por valor: un ajuste que no toca la sala no debe mover la cámara.
    const roomChanged = !this.design || JSON.stringify(this.design.room) !== JSON.stringify(design.room);
    this.design = design;
    this.materials = { ...materials };
    this.lib.apply(materials);
    this.rebuild();
    if (firstTime || roomChanged) this.setView("perspective", true);
    if (firstTime) this.playEntrance();
  }

  /** Cambia acabados en vivo. Solo reconstruye la geometría si cambia el tipo de puerta o el tirador. */
  setMaterials(m: Materials) {
    if (!this.design) return;
    const prev = this.materials;
    const geometryChanged =
      !prev || prev.doorStyle !== m.doorStyle || prev.handle !== m.handle || (prev.tile === "pintura") !== (m.tile === "pintura");
    this.materials = { ...m };
    this.lib.apply(m);
    if (geometryChanged) this.rebuild(true);
    else this.lib.fitFloor(this.design.room.length, this.design.room.width);
    this.requestRender();
  }

  /** Con la selección activa, tocar un mueble lo selecciona (en vez de abrir sus puertas). */
  setSelectMode(on: boolean) {
    this.selectOn = on;
    if (on && this.measureOn) this.setMeasureMode(false);
    if (!on) this.highlight(null);
    this.renderer.domElement.style.cursor = "";
  }

  /** Dibuja un contorno alrededor del módulo o alto con ese identificador. */
  highlight(id: string | null) {
    this.highlightId = id;
    for (const child of [...this.highlightGroup.children]) {
      this.highlightGroup.remove(child);
      const m = child as THREE.Mesh | THREE.LineSegments;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    const box = id && this.design ? selectionBox(this.design, id) : null;
    if (box) {
      const pad = 0.6;
      const size = new THREE.Vector3(box.x1 - box.x0 + pad * 2, box.y1 - box.y0 + pad * 2, box.z1 - box.z0 + pad * 2).multiplyScalar(CM);
      const center = new THREE.Vector3((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2).multiplyScalar(CM);
      const geo = new THREE.BoxGeometry(size.x, size.y, size.z);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: ACCENT, depthTest: false, transparent: true }));
      const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.16, depthWrite: false, depthTest: false }));
      for (const o of [edges, fill]) {
        o.position.copy(center);
        o.renderOrder = 12;
        this.highlightGroup.add(o);
      }
    }
    this.requestRender();
  }

  setNight(on: boolean) {
    this.night = on;
    this.requestRender();
  }

  get isNight() {
    return this.night;
  }

  /** Aparición de la cocina: fundido de 420 ms y cámara que llega con la misma curva. */
  private playEntrance() {
    if (this.opts.reducedMotion) return;
    const canvas = this.renderer.domElement;
    canvas.style.transition = "none";
    canvas.style.opacity = "0";
    void canvas.offsetWidth;
    requestAnimationFrame(() => {
      if (this.disposed) return;
      canvas.style.transition = `opacity ${FADE_MS}ms cubic-bezier(.16,1,.3,1)`;
      canvas.style.opacity = "1";
    });
    // La cámara parte algo más lejos y alta, y llega a su posición.
    const to = this.camera.position.clone();
    const target = this.controls.target.clone();
    const from = to.clone().sub(target).multiplyScalar(1.14).add(target);
    from.y += 0.25;
    this.camera.position.copy(from);
    this.camTween = { from, to, tFrom: target.clone(), tTo: target, t: 0, dur: 0.6, preset: "perspective" };
    this.controls.update();
  }

  setView(preset: ViewPreset, instant = false) {
    const pose = this.viewPose(preset);
    if (!pose) return;
    const { pos, target, fit } = pose;
    this.autoFrame = preset === "perspective" ? preset : null;
    this.controls.maxDistance = fit * 2.2;
    if (instant || this.opts.reducedMotion) {
      this.camTween = null;
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
    } else {
      this.camTween = { from: this.camera.position.clone(), to: pos, tFrom: this.controls.target.clone(), tTo: target, t: 0, dur: 0.6, preset };
    }
    this.requestRender();
  }

  /** Posición de cámara y objetivo de una vista, según el tamaño actual del visor. */
  private viewPose(preset: ViewPreset) {
    if (!this.design) return null;
    const { length: L, width: W, height: H } = this.design.room;
    const l = L * CM;
    const w = W * CM;
    const h = H * CM;
    const target = new THREE.Vector3(l / 2, 0.85, w / 2);
    const radius = 0.5 * Math.sqrt(l * l + w * w + h * h);
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const aspect = Math.max(0.5, this.camera.aspect);
    const fit = (radius / Math.sin(fov / 2)) * (aspect < 1 ? 1.25 / aspect : 1) * 0.92;
    let pos: THREE.Vector3;
    if (preset === "front") pos = new THREE.Vector3(l / 2, 1.55, w / 2 + fit);
    else if (preset === "top") {
      pos = new THREE.Vector3(l / 2, fit * 1.1, w / 2 + 0.01);
      target.y = 0;
    } else {
      // Mirar de frente a los muebles: la cámara se coloca hacia donde miran los tramos.
      let dx = 0;
      let dz = 0;
      for (const r of this.design.runs) {
        const n = INWARD[r.wall];
        dx += n[0] * (r.end - r.start);
        dz += n[1] * (r.end - r.start);
      }
      const walls = new Set(this.design.runs.map((r) => r.wall));
      let ang = Math.atan2(dx, dz);
      if (Math.hypot(dx, dz) < 1) {
        // Dos frentes enfrentados: se mira a lo largo del pasillo.
        ang = walls.has("A") || walls.has("C") ? Math.PI / 2 : 0.15;
      } else if (Math.abs(Math.sin(2 * ang)) < 0.35) {
        // Vista de tres cuartos si los muebles miran en una sola dirección (más cerrada en U).
        ang += walls.has("B") && walls.has("D") ? 0.3 : 0.5;
      }
      pos = new THREE.Vector3(l / 2 + Math.sin(ang) * fit * 0.88, fit * 0.62, w / 2 + Math.cos(ang) * fit * 0.88);
    }
    return { pos, target, fit };
  }

  /** Abre o cierra todo. Devuelve el nuevo estado. */
  toggleAll(open?: boolean): boolean {
    if (!this.kitchen) return false;
    const anyClosed = this.kitchen.openables.some((o) => o.target === 0);
    const next = open ?? anyClosed;
    for (const o of this.kitchen.openables) this.animateOpenable(o, next ? 1 : 0);
    this.opts.announce?.(next ? "Puertas y cajones abiertos" : "Puertas y cajones cerrados");
    return next;
  }

  setMeasureMode(on: boolean) {
    this.measureOn = on;
    this.clearMeasure();
    this.renderer.domElement.style.cursor = on ? "crosshair" : "";
    this.requestRender();
  }

  clearMeasure() {
    this.measurePts = [];
    this.measureGroup.clear();
    this.measureLabel.hidden = true;
    this.opts.onMeasure?.(null, 0);
    this.requestRender();
  }

  toDataURL(): string {
    this.render();
    return this.renderer.domElement.toDataURL("image/png");
  }

  /**
   * Renderiza varias cámaras a un tamaño fijo (para el PDF) y devuelve cada imagen como data URL JPEG.
   * Todo ocurre de forma síncrona: al terminar se restauran el tamaño del lienzo, la cámara del
   * usuario y los elementos auxiliares (selección, medición) antes de que el navegador pinte,
   * así que no hay parpadeo.
   */
  captureViews(presets: ViewPreset[], width = 1600, height = 1000, quality = 0.92): string[] {
    if (!this.design || this.disposed) return [];
    const canvas = this.renderer.domElement;
    const saved = {
      pos: this.camera.position.clone(),
      target: this.controls.target.clone(),
      maxDistance: this.controls.maxDistance,
      aspect: this.camera.aspect,
      pixelRatio: this.renderer.getPixelRatio(),
      tween: this.camTween,
      highlight: this.highlightGroup.visible,
      measure: this.measureGroup.visible,
      auto: this.autoFrame,
    };
    this.camTween = null;
    this.highlightGroup.visible = false;
    this.measureGroup.visible = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const shots: string[] = [];
    try {
      for (const p of presets) {
        this.setView(p, true);
        this.camTween = null;
        // Acerca un poco la cámara: con un formato apaisado fijo la cocina quedaría pequeña en la imagen.
        const k = p === "perspective" ? 0.76 : 0.86;
        this.camera.position.sub(this.controls.target).multiplyScalar(k).add(this.controls.target);
        this.controls.update();
        this.render();
        shots.push(canvas.toDataURL("image/jpeg", quality));
      }
    } finally {
      this.renderer.setPixelRatio(saved.pixelRatio);
      this.camera.position.copy(saved.pos);
      this.controls.target.copy(saved.target);
      this.controls.maxDistance = saved.maxDistance;
      this.camera.aspect = saved.aspect;
      this.highlightGroup.visible = saved.highlight;
      this.measureGroup.visible = saved.measure;
      this.camTween = saved.tween;
      this.autoFrame = null;
      this.resize();
      this.autoFrame = saved.auto;
      this.controls.update();
      this.render();
    }
    return shots;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.kitchen?.dispose();
    this.geo.dispose();
    this.lib.dispose();
    this.envTex.dispose();
    this.bgTex.dispose();
    this.clearGround();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.measureLabel.remove();
    this.highlight(null);
  }

  /* ---------- Escena ---------- */

  private rebuild(keepOpenState = false) {
    if (!this.design || !this.materials) return;
    const prevOpen = new Map(this.kitchen?.openables.map((o) => [o.id, o.target]) ?? []);
    if (this.kitchen) {
      this.scene.remove(this.kitchen.root);
      this.kitchen.dispose();
    }
    const spec = buildSceneSpec(this.design, this.materials);
    this.kitchen = buildKitchen(spec, this.lib, this.geo);
    this.scene.add(this.kitchen.root);
    if (keepOpenState) {
      for (const o of this.kitchen.openables) {
        const t = prevOpen.get(o.id) ?? 0;
        o.t = o.target = t;
        applyMotion(o);
      }
    }
    this.animating.clear();
    const { length: L, width: W, height: H } = this.design.room;
    this.roomSize.set(L * CM, H * CM, W * CM);
    this.placeSun();
    this.buildGround();
    this.buildNightLights();
    this.clearMeasure();
    this.highlight(this.highlightId && selectionBox(this.design, this.highlightId) ? this.highlightId : null);
    this.requestRender();
  }

  /** Luz de estudio: alta y lateral, con sombras suaves; relleno suave desde el lado contrario. */
  private placeSun() {
    const { x: l, y: h, z: w } = this.roomSize;
    const center = new THREE.Vector3(l / 2, 0.5, w / 2);
    const R = Math.max(l, w) + 1.5;
    this.sun.position.set(center.x - R * 0.55, h + R * 0.9, center.z + R * 0.7);
    this.sun.target.position.copy(center);
    // Relleno frontal con sombras suaves: marca el contorno de los muebles altos y los encuentros con la pared.
    let fx = 0;
    let fz = 0;
    for (const r of this.design?.runs ?? []) {
      const n = INWARD[r.wall];
      fx += n[0] * (r.end - r.start);
      fz += n[1] * (r.end - r.start);
    }
    const fl = Math.hypot(fx, fz);
    if (fl < 1) {
      fx = 0.3;
      fz = 1;
    } else {
      fx /= fl;
      fz /= fl;
    }
    this.fill.position.set(center.x + fx * R, h * 0.35 + R * 0.55, center.z + fz * R);
    this.fill.target.position.copy(center);
    this.fill.shadow.camera.left = -(0.5 * Math.hypot(l, w) + 1.2);
    this.fill.shadow.camera.right = 0.5 * Math.hypot(l, w) + 1.2;
    this.fill.shadow.camera.top = 0.5 * Math.hypot(l, w) + 1.2;
    this.fill.shadow.camera.bottom = -(0.5 * Math.hypot(l, w) + 1.2);
    this.fill.shadow.camera.near = 0.5;
    this.fill.shadow.camera.far = this.fill.position.distanceTo(center) + 0.5 * Math.hypot(l, w) * 2 + 2.4;
    this.fill.shadow.camera.updateProjectionMatrix();
    const cam = this.sun.shadow.camera;
    const r = 0.5 * Math.hypot(l, w) + 1.2;
    cam.left = -r;
    cam.right = r;
    cam.top = r;
    cam.bottom = -r;
    cam.near = 0.5;
    cam.far = this.sun.position.distanceTo(center) + r * 2;
    cam.updateProjectionMatrix();
    // Las paredes no proyectan sombra: con la luz de fuera taparían media estancia.
    for (const w2 of this.kitchen?.walls ?? []) w2.group.traverse((o) => ((o as THREE.Mesh).castShadow = false));
  }

  /** Sombra de contacto: plano que solo recibe sombra y una penumbra suave alrededor de la estancia. */
  private buildGround() {
    this.clearGround();
    const { x: l, z: w } = this.roomSize;
    const catcher = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: "#1B1A18", opacity: 0.18 }),
    );
    catcher.position.set(l / 2, -0.004, w / 2);
    catcher.receiveShadow = true;
    catcher.renderOrder = -2;
    // Penumbra horneada: rectángulo de la estancia desenfocado, que se funde a transparente.
    const m = 1.8;
    const tex = haloTexture(l, w, m);
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(l + m * 2, w + m * 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }),
    );
    halo.position.set(l / 2, -0.003, w / 2);
    halo.renderOrder = -1;
    this.ground.add(catcher, halo);
  }

  private clearGround() {
    for (const child of [...this.ground.children]) {
      this.ground.remove(child);
      const m = child as THREE.Mesh;
      m.geometry.dispose();
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  }

  private paintBackground(k: number) {
    if (this.bgK === k) return;
    this.bgK = k;
    const ctx = this.bgCanvas.getContext("2d")!;
    const amb = new THREE.Color(AMBIENT_BG);
    const top = new THREE.Color(STUDIO_TOP).lerp(amb, k);
    const bottom = new THREE.Color(STUDIO_BOTTOM).lerp(amb, k);
    const g = ctx.createLinearGradient(0, 0, 0, this.bgCanvas.height);
    g.addColorStop(0, "#" + top.getHexString());
    g.addColorStop(1, "#" + bottom.getHexString());
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.bgCanvas.width, this.bgCanvas.height);
    this.bgTex.needsUpdate = true;
  }

  /** Modo «Ambiente»: LED bajo muebles en blanco cálido suave (≈ 3000 K), sin bañar paredes. */
  private buildNightLights() {
    this.nightLights.clear();
    if (!this.kitchen || !this.design) return;
    const warm = "#FFD6AC";
    for (const p of pickEvenly(this.kitchen.ledSpots, 4)) {
      const light = new THREE.PointLight(warm, 0, 1.6, 2);
      light.position.copy(p).add(new THREE.Vector3(0, -0.08, 0));
      light.userData.base = 1.8;
      this.nightLights.add(light);
    }
    for (const p of pickEvenly(this.kitchen.pendantSpots, 3)) {
      const light = new THREE.PointLight(warm, 0, 2.4, 2);
      light.position.copy(p);
      light.userData.base = 1.6;
      this.nightLights.add(light);
    }
    // Focos de techo: luz general baja y neutra, proporcional al número de focos.
    const spots = this.design.lighting.spots;
    if (spots > 0) {
      const ceiling = new THREE.PointLight("#FFF1E0", 0, 0, 2);
      ceiling.position.set(this.roomSize.x / 2, this.roomSize.y - 0.2, this.roomSize.z / 2);
      ceiling.userData.base = Math.min(1.6, 0.5 + spots * 0.12);
      this.nightLights.add(ceiling);
    }
  }

  /** Mezcla «Estudio» (k = 0) y «Ambiente» (k = 1). */
  private applyDayNight() {
    const k = this.nightK;
    const mixK = (a: number, b: number) => a * (1 - k) + b * k;
    this.paintBackground(k);
    this.scene.environmentIntensity = mixK(0.45, 0.12);
    this.hemi.intensity = mixK(0.3, 0.1);
    this.sun.intensity = mixK(2.3, 0.45);
    this.sun.color.set("#FFF4E8").lerp(new THREE.Color("#E8ECF4"), k);
    this.fill.intensity = mixK(0.6, 0.08);
    this.fill.castShadow = k < 0.5;
    this.sun.castShadow = true;
    for (const l of this.nightLights.children as THREE.PointLight[]) {
      l.intensity = ((l.userData.base as number | undefined) ?? 2) * k;
    }
    this.lib.setNight(k > 0.5, k);
    this.renderer.toneMappingExposure = mixK(1, 1.1);
  }

  /* ---------- Interacción ---------- */

  private onPointerDown = (e: PointerEvent) => {
    this.pointer = { x: e.clientX, y: e.clientY, down: performance.now(), id: e.pointerId };
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.pointer.id) return;
    const moved = Math.hypot(e.clientX - this.pointer.x, e.clientY - this.pointer.y);
    if (moved > 6 || performance.now() - this.pointer.down > 600) return;
    if (this.measureOn) this.addMeasurePoint(e);
    else if (this.selectOn) this.tapSelect(e);
    else this.tapOpenable(e);
  };

  private hoverPending = false;
  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || this.measureOn || this.hoverPending || e.buttons) return;
    this.hoverPending = true;
    requestAnimationFrame(() => {
      this.hoverPending = false;
      const hit = this.raycast(e, this.kitchen?.interactive ?? []);
      const over = this.selectOn ? this.pickElementId(hit?.object ?? null) : hit?.object.userData.openable;
      this.renderer.domElement.style.cursor = over ? "pointer" : "";
    });
  };

  private raycast(e: { clientX: number; clientY: number }, objects: THREE.Object3D[]) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.intersectObjects(objects, false).find((hit) => isShown(hit.object)) ?? null;
  }

  /** Sube por la jerarquía hasta el grupo cuyo nombre es el id de un módulo o alto. */
  private pickElementId(obj: THREE.Object3D | null): string | null {
    if (!this.design) return null;
    const d = this.design;
    const ids = new Set([...d.runs.flatMap((r) => r.modules.map((m) => m.id)), ...(d.island?.modules.map((m) => m.id) ?? []), ...d.uppers.map((u) => u.id)]);
    for (let n = obj; n; n = n.parent) if (ids.has(n.name)) return n.name;
    return null;
  }

  private tapSelect(e: PointerEvent) {
    if (!this.kitchen) return;
    const hit = this.raycast(e, [...this.kitchen.interactive, ...this.kitchen.measurable]);
    this.opts.onSelect?.(this.pickElementId(hit?.object ?? null));
  }

  private tapOpenable(e: PointerEvent) {
    if (!this.kitchen) return;
    const all = [...this.kitchen.interactive, ...this.kitchen.measurable];
    const hit = this.raycast(e, all);
    const o = hit?.object.userData.openable as OpenableRuntime | undefined;
    if (!o) return;
    const open = o.target === 0;
    this.animateOpenable(o, open ? 1 : 0);
    this.opts.announce?.(`${o.label} ${stateWord(o.label, open)}`);
  }

  private animateOpenable(o: OpenableRuntime, target: number) {
    o.target = target;
    if (this.opts.reducedMotion) {
      o.t = target;
      applyMotion(o);
      this.requestRender();
      return;
    }
    this.animating.add(o);
    this.requestRender();
  }

  private addMeasurePoint(e: PointerEvent) {
    if (!this.kitchen) return;
    const hit = this.raycast(e, this.kitchen.measurable.concat(this.kitchen.interactive));
    if (!hit) return;
    if (this.measurePts.length >= 2) this.clearMeasure();
    const p = hit.point.clone();
    this.measurePts.push(p);
    const dot = new THREE.Mesh(
      this.geo.get("measure-dot", () => new THREE.SphereGeometry(0.025, 16, 12)),
      new THREE.MeshBasicMaterial({ color: "#A2492F", depthTest: false }),
    );
    dot.renderOrder = 10;
    dot.position.copy(p);
    this.measureGroup.add(dot);
    if (this.measurePts.length === 2) {
      const [a, b] = this.measurePts as [THREE.Vector3, THREE.Vector3];
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([a, b]),
        new THREE.LineBasicMaterial({ color: "#A2492F", depthTest: false }),
      );
      line.renderOrder = 10;
      this.measureGroup.add(line);
      const cm = Math.round(a.distanceTo(b) / CM);
      this.measureLabel.textContent = `${cm} cm`;
      this.measureLabel.hidden = false;
      this.opts.onMeasure?.(cm, 2);
    } else {
      this.opts.onMeasure?.(null, 1);
    }
    this.requestRender();
  }

  /* ---------- Bucle de render bajo demanda ---------- */

  requestRender() {
    if (this.disposed) return;
    this.needsRender = true;
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private lastTime = 0;
  private tick = (time: number) => {
    this.frame = 0;
    const dt = Math.min(0.1, this.lastTime ? (time - this.lastTime) / 1000 : 0.016);
    this.lastTime = time;
    let keepGoing = false;

    // Puertas y cajones.
    for (const o of this.animating) {
      const speed = 3.2;
      o.t += Math.sign(o.target - o.t) * dt * speed;
      if ((o.target === 1 && o.t >= 1) || (o.target === 0 && o.t <= 0)) {
        o.t = o.target;
        this.animating.delete(o);
      }
      applyMotion(o);
    }
    if (this.animating.size) keepGoing = true;

    // Día / noche.
    const targetK = this.night ? 1 : 0;
    if (this.nightK !== targetK) {
      this.nightK = this.opts.reducedMotion ? targetK : THREE.MathUtils.clamp(this.nightK + Math.sign(targetK - this.nightK) * dt * 2.5, 0, 1);
      keepGoing = true;
    }
    this.applyDayNight();

    // Transición de cámara.
    if (this.camTween) {
      const tw = this.camTween;
      if (tw.preset) {
        // El destino se recalcula: el contenedor puede cambiar de tamaño durante la llegada.
        const pose = this.viewPose(tw.preset);
        if (pose) {
          tw.to.copy(pose.pos);
          tw.tTo.copy(pose.target);
          this.controls.maxDistance = pose.fit * 2.2;
        }
      }
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const k = EASE_OUT(tw.t);
      this.camera.position.lerpVectors(tw.from, tw.to, k);
      this.controls.target.lerpVectors(tw.tFrom, tw.tTo, k);
      if (tw.t >= 1) this.camTween = null;
      keepGoing = true;
    }

    // Mantener el objetivo dentro de la estancia.
    const t = this.controls.target;
    t.x = THREE.MathUtils.clamp(t.x, -0.5, this.roomSize.x + 0.5);
    t.z = THREE.MathUtils.clamp(t.z, -0.5, this.roomSize.z + 0.5);
    t.y = THREE.MathUtils.clamp(t.y, 0, this.roomSize.y);
    if (this.controls.update()) keepGoing = true;

    if (this.needsRender || keepGoing) {
      this.render();
      this.needsRender = false;
    }
    if (keepGoing) this.frame = requestAnimationFrame(this.tick);
    else this.lastTime = 0;
  };

  private render() {
    this.cullWalls();
    this.renderer.render(this.scene, this.camera);
    this.updateMeasureLabel();
  }

  /** Oculta las paredes que quedan entre la cámara y la cocina (vista de maqueta). */
  private cullWalls() {
    if (!this.kitchen) return;
    const cam = this.camera.position;
    for (const w of this.kitchen.walls) {
      const toCam = cam.clone().sub(w.point);
      w.group.visible = toCam.dot(w.inward) > -0.05;
    }
  }

  private updateMeasureLabel() {
    if (this.measurePts.length !== 2 || this.measureLabel.hidden) return;
    const [a, b] = this.measurePts as [THREE.Vector3, THREE.Vector3];
    const mid = a.clone().add(b).multiplyScalar(0.5).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.measureLabel.style.transform = `translate(${((mid.x + 1) / 2) * rect.width}px, ${((1 - mid.y) / 2) * rect.height}px) translate(-50%, -140%)`;
  }

  resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Si el usuario no ha movido la cámara, la vista sigue bien encuadrada con el nuevo tamaño.
    if (this.autoFrame && !this.camTween && this.design) this.setView(this.autoFrame, true);
    this.requestRender();
  }
}

function isShown(o: THREE.Object3D | null): boolean {
  for (let n = o; n; n = n.parent) if (!n.visible) return false;
  return true;
}

function applyMotion(o: OpenableRuntime) {
  const k = easeInOut(o.t);
  const g = o.group;
  g.rotation.set(0, 0, 0);
  g.position.set(0, 0, 0);
  switch (o.motion.type) {
    case "hinge-left":
      g.rotation.y = -o.motion.angle * k;
      break;
    case "hinge-right":
      g.rotation.y = o.motion.angle * k;
      break;
    case "hinge-bottom":
      g.rotation.x = o.motion.angle * k;
      break;
    case "hinge-top":
      g.rotation.x = -o.motion.angle * k;
      break;
    case "slide":
      g.position.z = o.motion.distance * k;
      break;
  }
}

const MASCULINE = ["Cajón", "Horno", "Lavavajillas", "Frigorífico", "Congelador"];
function stateWord(label: string, open: boolean) {
  const m = MASCULINE.some((w) => label.startsWith(w));
  return open ? (m ? "abierto" : "abierta") : m ? "cerrado" : "cerrada";
}

/** Curva cubic-bezier(x1, y1, x2, y2) como en CSS (Newton con respaldo por bisección). */
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(t) - x;
      if (Math.abs(err) < 1e-5) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    while (hi - lo > 1e-5) {
      if (sx(t) < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

/** Penumbra alrededor de la estancia: rectángulo desenfocado que se funde a transparente. */
function haloTexture(l: number, w: number, margin: number): THREE.CanvasTexture {
  const totalL = l + margin * 2;
  const totalW = w + margin * 2;
  const scale = 512 / Math.max(totalL, totalW);
  const cw = Math.ceil(totalL * scale);
  const ch = Math.ceil(totalW * scale);
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d")!;
  const off = cw + 100;
  ctx.shadowColor = "rgba(24,22,20,0.34)";
  ctx.shadowBlur = margin * 0.55 * scale;
  ctx.shadowOffsetX = off;
  ctx.fillStyle = "#000";
  ctx.fillRect(margin * scale - off, margin * scale, l * scale, w * scale);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function pickEvenly<T>(list: T[], n: number): T[] {
  if (list.length <= n) return list;
  return Array.from({ length: n }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / n)]!);
}
