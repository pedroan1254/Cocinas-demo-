import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Box, Cylinder, Frame, Motion, Part, SceneSpec, Slab, WallSpec } from "./layout";
import type { MaterialLibrary } from "./materials";
import { contactShadowTexture } from "./textures";

/** Cache de geometrías: misma medida → misma geometría en GPU. */
export class GeometryCache {
  private map = new Map<string, THREE.BufferGeometry>();
  readonly unitBox = new THREE.BoxGeometry(1, 1, 1);

  get<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
    let g = this.map.get(key);
    if (!g) {
      g = make();
      this.map.set(key, g);
    }
    return g as T;
  }

  box(w: number, h: number, d: number, r = 0): THREE.BufferGeometry {
    const k = `b|${w.toFixed(1)}|${h.toFixed(1)}|${d.toFixed(1)}|${r.toFixed(2)}`;
    return this.get(k, () => {
      const rr = Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
      return rr > 0.05 ? new RoundedBoxGeometry(w, h, d, 2, rr) : new THREE.BoxGeometry(w, h, d);
    });
  }

  cylinder(rt: number, rb: number, h: number, open = false): THREE.BufferGeometry {
    const k = `c|${rt}|${rb}|${h.toFixed(1)}|${open}`;
    return this.get(k, () => new THREE.CylinderGeometry(rt, rb, h, Math.max(12, Math.min(32, Math.round(rt * 3))), 1, open));
  }

  get size() {
    return this.map.size;
  }

  dispose() {
    for (const g of this.map.values()) g.dispose();
    this.map.clear();
  }
}

export interface OpenableRuntime {
  id: string;
  label: string;
  motion: Motion;
  group: THREE.Group;
  /** 0 = cerrado, 1 = abierto. */
  t: number;
  target: number;
}

export interface BuiltKitchen {
  root: THREE.Group;
  openables: OpenableRuntime[];
  /** Mallas que se pueden tocar para abrir. */
  interactive: THREE.Object3D[];
  /** Todo lo que admite medición (superficies). */
  measurable: THREE.Object3D[];
  ledSpots: THREE.Vector3[];
  pendantSpots: THREE.Vector3[];
  /** Ventanas en coordenadas de mundo (m): centro y normal hacia el exterior. */
  windows: { center: THREE.Vector3; outward: THREE.Vector3 }[];
  /** Paredes (m): se ocultan cuando la cámara queda por fuera, como en una maqueta. */
  walls: { group: THREE.Group; point: THREE.Vector3; inward: THREE.Vector3 }[];
  dispose(): void;
}

const CM = 0.01;

function frameMatrix(f: Frame): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(f.rotY).setPosition(f.origin.x, 0, f.origin.z);
}

function frameGroup(f: Frame): THREE.Group {
  const g = new THREE.Group();
  g.position.set(f.origin.x, 0, f.origin.z);
  g.rotation.y = f.rotY;
  return g;
}

export function buildKitchen(spec: SceneSpec, lib: MaterialLibrary, geo: GeometryCache): BuiltKitchen {
  const root = new THREE.Group();
  root.name = "cocina";
  root.scale.setScalar(CM);
  const openables: OpenableRuntime[] = [];
  const interactive: THREE.Object3D[] = [];
  const measurable: THREE.Object3D[] = [];
  const disposables: { dispose(): void }[] = [];

  // Piezas estáticas repetidas (cascos y zócalos) → InstancedMesh por material.
  const instances = new Map<string, THREE.Matrix4[]>();

  const makeMesh = (part: Part): THREE.Object3D | null => {
    switch (part.kind) {
      case "box": {
        const mesh = new THREE.Mesh(geo.box(part.size[0], part.size[1], part.size[2], part.radius ?? 0), lib.get(part.slot));
        mesh.position.set(...part.pos);
        shadows(mesh, part);
        return mesh;
      }
      case "cylinder":
        return cylinderMesh(part);
      case "slab":
        return slabMesh(part);
      case "basin": {
        const mesh = new THREE.Mesh(geo.box(part.size[0], part.size[1], part.size[2]), lib.basin);
        mesh.position.set(...part.pos);
        mesh.receiveShadow = true;
        return mesh;
      }
    }
  };

  const shadows = (mesh: THREE.Mesh, part: Box) => {
    const small = Math.min(part.size[0], part.size[1], part.size[2]) < 0.8 && Math.max(...part.size) < 40;
    mesh.castShadow = part.castShadow ?? !small;
    mesh.receiveShadow = true;
  };

  const cylinderMesh = (part: Cylinder) => {
    const mesh = new THREE.Mesh(geo.cylinder(part.radiusTop, part.radiusBottom, part.height), lib.get(part.slot));
    mesh.position.set(...part.pos);
    if (part.axis === "x") mesh.rotation.z = Math.PI / 2;
    if (part.axis === "z") mesh.rotation.x = Math.PI / 2;
    mesh.castShadow = part.height > 5;
    mesh.receiveShadow = true;
    return mesh;
  };

  const slabMesh = (part: Slab) => {
    const shape = new THREE.Shape();
    shape.moveTo(0, part.z0);
    shape.lineTo(part.length, part.z0);
    shape.lineTo(part.length, part.z0 + part.depth);
    shape.lineTo(0, part.z0 + part.depth);
    shape.closePath();
    for (const h of part.holes) {
      const p = new THREE.Path();
      p.moveTo(h.x, h.z);
      p.lineTo(h.x, h.z + h.d);
      p.lineTo(h.x + h.w, h.z + h.d);
      p.lineTo(h.x + h.w, h.z);
      p.closePath();
      shape.holes.push(p);
    }
    const g = new THREE.ExtrudeGeometry(shape, { depth: part.thickness - 0.4, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.2, bevelSegments: 2, curveSegments: 4 });
    g.rotateX(Math.PI / 2);
    g.translate(0, part.y + part.thickness - 0.2, 0);
    disposables.push(g);
    const mesh = new THREE.Mesh(g, lib.get(part.slot));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  for (const mod of spec.modules) {
    const group = frameGroup(mod.frame);
    group.name = mod.id;
    const fm = frameMatrix(mod.frame);
    for (const part of mod.parts) {
      if (part.kind === "box" && part.instanced) {
        const m = new THREE.Matrix4().compose(new THREE.Vector3(...part.pos), new THREE.Quaternion(), new THREE.Vector3(...part.size));
        const list = instances.get(part.slot) ?? [];
        list.push(fm.clone().multiply(m));
        instances.set(part.slot, list);
        continue;
      }
      const mesh = makeMesh(part);
      if (mesh) {
        group.add(mesh);
        measurable.push(mesh);
      }
    }
    for (const o of mod.openables) {
      const pivot = new THREE.Group();
      pivot.position.set(...o.pivot);
      const motion = new THREE.Group();
      pivot.add(motion);
      const rt: OpenableRuntime = { id: o.id, label: o.label, motion: o.motion, group: motion, t: 0, target: 0 };
      for (const part of o.parts) {
        const mesh = makeMesh(part);
        if (!mesh) continue;
        mesh.userData.openable = rt;
        motion.add(mesh);
        interactive.push(mesh);
        measurable.push(mesh);
      }
      group.add(pivot);
      openables.push(rt);
    }
    root.add(group);
  }

  for (const [slot, mats] of instances) {
    const im = new THREE.InstancedMesh(geo.unitBox, lib.get(slot as Box["slot"]), mats.length);
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    root.add(im);
    disposables.push({ dispose: () => im.dispose() });
  }

  /* ---------- Estancia ---------- */
  const { length: L, width: W } = spec.room;
  const floorGeo = new THREE.PlaneGeometry(L, W);
  floorGeo.rotateX(-Math.PI / 2);
  floorGeo.translate(L / 2, 0, W / 2);
  disposables.push(floorGeo);
  const floor = new THREE.Mesh(floorGeo, lib.floor);
  floor.receiveShadow = true;
  floor.name = "suelo";
  root.add(floor);
  measurable.push(floor);
  lib.fitFloor(L, W);

  const shadowTex = contactShadowTexture(L, W, spec.footprints);
  disposables.push(shadowTex);
  const shadowMat = lib.shadow.clone();
  shadowMat.map = shadowTex;
  shadowMat.color.set("#ffffff");
  shadowMat.blending = THREE.MultiplyBlending;
  shadowMat.premultipliedAlpha = true;
  disposables.push(shadowMat);
  const shadowGeo = new THREE.PlaneGeometry(L, W);
  shadowGeo.rotateX(-Math.PI / 2);
  shadowGeo.translate(L / 2, 0.15, W / 2);
  disposables.push(shadowGeo);
  const contact = new THREE.Mesh(shadowGeo, shadowMat);
  contact.renderOrder = 1;
  root.add(contact);
  // La textura se pinta en negro con alfa: la invertimos para el modo multiplicar.
  invertForMultiply(shadowTex);

  const windows: BuiltKitchen["windows"] = [];
  const walls: BuiltKitchen["walls"] = [];
  for (const w of spec.walls) {
    const { group, meshes, wins } = buildWall(w, lib, geo, disposables);
    root.add(group);
    walls.push({
      group,
      point: new THREE.Vector3(w.frame.origin.x, 0, w.frame.origin.z).multiplyScalar(CM),
      inward: new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), w.frame.rotY),
    });
    measurable.push(...meshes);
    windows.push(...wins);
  }

  /* ---------- Luces decorativas ---------- */
  const ledSpots: THREE.Vector3[] = [];
  const pendantSpots: THREE.Vector3[] = [];
  for (const l of spec.lights) {
    if (l.kind === "led") {
      const m = new THREE.Mesh(geo.box(l.length ?? 40, 0.6, 1.4), lib.get("led"));
      m.position.set(...l.pos);
      m.rotation.y = l.rotY ?? 0;
      root.add(m);
      ledSpots.push(new THREE.Vector3(...l.pos).multiplyScalar(CM));
    }
    if (l.kind === "pendant") {
      const g = new THREE.Group();
      g.position.set(...l.pos);
      const cordLen = spec.room.height - l.pos[1];
      const cord = new THREE.Mesh(geo.cylinder(0.25, 0.25, cordLen), lib.get("dark"));
      cord.position.y = cordLen / 2;
      const shade = new THREE.Mesh(geo.cylinder(5, 17, 20, true), lib.get("pendant"));
      shade.position.y = -2;
      shade.castShadow = true;
      const bulb = new THREE.Mesh(geo.get("sphere-4", () => new THREE.SphereGeometry(4, 16, 12)), lib.get("bulb"));
      bulb.position.y = -6;
      g.add(cord, shade, bulb);
      root.add(g);
      pendantSpots.push(new THREE.Vector3(l.pos[0], l.pos[1] - 10, l.pos[2]).multiplyScalar(CM));
    }
  }

  return {
    root,
    openables,
    interactive,
    measurable,
    ledSpots,
    pendantSpots,
    windows,
    walls,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

function invertForMultiply(tex: THREE.CanvasTexture) {
  const c = tex.image as HTMLCanvasElement;
  const ctx = c.getContext("2d")!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3]! / 255;
    const v = Math.round(255 * (1 - a));
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  tex.needsUpdate = true;
}

function buildWall(w: WallSpec, lib: MaterialLibrary, geo: GeometryCache, disposables: { dispose(): void }[]) {
  const group = frameGroup(w.frame);
  group.name = `pared-${w.wall}`;
  const meshes: THREE.Object3D[] = [];
  const wins: BuiltKitchen["windows"] = [];

  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(w.length, 0);
  shape.lineTo(w.length, w.height);
  shape.lineTo(0, w.height);
  shape.closePath();
  for (const h of w.holes) shape.holes.push(rectPath(h.u0, h.y0, h.u1, h.y1));
  const g = new THREE.ShapeGeometry(shape);
  disposables.push(g);
  const wall = new THREE.Mesh(g, lib.wall);
  wall.receiveShadow = true;
  wall.castShadow = true;
  group.add(wall);
  meshes.push(wall);

  // Azulejo del frente de trabajo (con huecos de ventana).
  for (const t of w.tiles) {
    const s = new THREE.Shape();
    s.moveTo(t.u0, t.y0);
    s.lineTo(t.u1, t.y0);
    s.lineTo(t.u1, t.y1);
    s.lineTo(t.u0, t.y1);
    s.closePath();
    for (const h of w.holes) {
      const u0 = Math.max(h.u0, t.u0);
      const u1 = Math.min(h.u1, t.u1);
      const y0 = Math.max(h.y0, t.y0);
      const y1 = Math.min(h.y1, t.y1);
      if (u1 - u0 > 1 && y1 - y0 > 1) {
        if (u0 <= t.u0 + 0.5 || u1 >= t.u1 - 0.5 || y0 <= t.y0 + 0.5 || y1 >= t.y1 - 0.5) {
          // Hueco que toca el borde: recortamos con un agujero ligeramente interior.
          s.holes.push(rectPath(Math.max(u0, t.u0 + 0.1), Math.max(y0, t.y0 + 0.1), Math.min(u1, t.u1 - 0.1), Math.min(y1, t.y1 - 0.1)));
        } else {
          s.holes.push(rectPath(u0, y0, u1, y1));
        }
      }
    }
    const tg = new THREE.ShapeGeometry(s);
    disposables.push(tg);
    const tile = new THREE.Mesh(tg, lib.tile);
    tile.position.z = 0.25;
    tile.receiveShadow = true;
    group.add(tile);
    meshes.push(tile);
  }

  for (const h of w.holes) {
    const hw = h.u1 - h.u0;
    const hh = h.y1 - h.y0;
    const cx = (h.u0 + h.u1) / 2;
    const reveal = 14;
    // Mochetas (grosor del muro).
    const sides: [number, number, number, number, number, number][] = [
      [h.u0, (h.y0 + h.y1) / 2, -reveal / 2, 0.5, hh, reveal],
      [h.u1, (h.y0 + h.y1) / 2, -reveal / 2, 0.5, hh, reveal],
      [cx, h.y1, -reveal / 2, hw, 0.5, reveal],
    ];
    if (h.kind === "window") sides.push([cx, h.y0, -reveal / 2, hw, 0.5, reveal]);
    for (const [x, y, z, sw, sh, sd] of sides) {
      const m = new THREE.Mesh(geo.box(sw, sh, sd), lib.reveal);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      group.add(m);
    }
    if (h.kind === "window") {
      const f = 5;
      const frameParts: [number, number, number, number][] = [
        [cx, h.y0 + f / 2, hw, f],
        [cx, h.y1 - f / 2, hw, f],
        [h.u0 + f / 2, (h.y0 + h.y1) / 2, f, hh],
        [h.u1 - f / 2, (h.y0 + h.y1) / 2, f, hh],
        [cx, (h.y0 + h.y1) / 2, 4, hh - f * 2],
      ];
      for (const [x, y, fw, fh] of frameParts) {
        const m = new THREE.Mesh(geo.box(fw, fh, 6, 0.4), lib.get("frame"));
        m.position.set(x, y, -8);
        m.castShadow = true;
        group.add(m);
      }
      const glass = new THREE.Mesh(geo.get(`glass|${hw}|${hh}`, () => new THREE.PlaneGeometry(hw - f * 2, hh - f * 2)), lib.get("glass"));
      glass.position.set(cx, (h.y0 + h.y1) / 2, -8);
      glass.renderOrder = 2;
      group.add(glass);
      if (h.y0 > 5) {
        const sill = new THREE.Mesh(geo.box(hw + 6, 2.5, reveal + 3, 0.4), lib.get("sill"));
        sill.position.set(cx, h.y0 - 1.25, -reveal / 2 + 1.5);
        sill.receiveShadow = true;
        sill.castShadow = true;
        group.add(sill);
        meshes.push(sill);
      }
      // Centro y normal exterior en mundo (m).
      const local = new THREE.Vector3(cx, (h.y0 + h.y1) / 2, 0);
      const world = local.clone().applyMatrix4(frameMatrix(w.frame)).multiplyScalar(CM);
      const outward = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), w.frame.rotY);
      wins.push({ center: world, outward });
    } else {
      // Puerta: tapajuntas y fondo oscuro (pasillo).
      const a = 7;
      for (const [x, y, fw, fh] of [
        [h.u0 - a / 2, hh / 2, a, hh + a],
        [h.u1 + a / 2, hh / 2, a, hh + a],
        [cx, h.y1 + a / 2, hw + a * 2, a],
      ] as const) {
        const m = new THREE.Mesh(geo.box(fw, fh, 1.6, 0.3), lib.get("frame"));
        m.position.set(x, y, 0.8);
        group.add(m);
      }
      const hall = new THREE.Mesh(geo.get(`hall|${hw}|${hh}`, () => new THREE.PlaneGeometry(hw, hh)), lib.hall);
      hall.position.set(cx, hh / 2, -reveal);
      group.add(hall);
    }
  }
  return { group, meshes, wins };
}

function rectPath(u0: number, y0: number, u1: number, y1: number) {
  const p = new THREE.Path();
  p.moveTo(u0, y0);
  p.lineTo(u0, y1);
  p.lineTo(u1, y1);
  p.lineTo(u1, y0);
  p.closePath();
  return p;
}
