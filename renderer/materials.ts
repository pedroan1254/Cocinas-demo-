import * as THREE from "three";
import { COUNTERTOPS, FLOORS, FRONT_FINISHES, TILES, findFinish, type FinishOption } from "../config/catalog";
import type { Materials } from "../schema/design";
import type { MatSlot } from "./layout";
import { finishTexture, inductionTexture } from "./textures";

/**
 * Biblioteca de materiales PBR compartidos. Cambiar un acabado actualiza el
 * material en vivo, sin reconstruir la escena ni volver a llamar a la IA.
 */
const WALL_SHOWROOM = new THREE.Color("#6F6B66");

export class MaterialLibrary {
  private slots = new Map<string, THREE.Material>();
  readonly wall = new THREE.MeshStandardMaterial({ color: "#F1EDE6", roughness: 0.95, side: THREE.FrontSide });
  readonly reveal = new THREE.MeshStandardMaterial({ color: "#E9E4DB", roughness: 0.95, side: THREE.DoubleSide });
  readonly floor = new THREE.MeshStandardMaterial({ color: "#CFAE85", roughness: 0.6 });
  readonly tile = new THREE.MeshPhysicalMaterial({ color: "#F4F2EE", roughness: 0.25, side: THREE.FrontSide });
  readonly basin = new THREE.MeshStandardMaterial({ color: "#B9BDC0", metalness: 1, roughness: 0.32, side: THREE.BackSide });
  readonly hall = new THREE.MeshBasicMaterial({ color: "#2A2724" });
  readonly shadow = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: "#000000" });
  private current: Materials | null = null;
  private night = false;

  constructor() {
    const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
    const phys = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(p);
    this.slots.set("front", phys({ color: "#EEEAE2", roughness: 0.55, clearcoat: 0.15, clearcoatRoughness: 0.5 }));
    this.slots.set("carcass", std({ color: "#E8E4DE", roughness: 0.8 }));
    this.slots.set("counter", phys({ color: "#F2F0EC", roughness: 0.25, clearcoat: 0.4 }));
    this.slots.set("plinth", std({ color: "#3A3B3D", roughness: 0.7 }));
    this.slots.set("steel", std({ color: "#C9CDD0", metalness: 1, roughness: 0.32 }));
    this.slots.set("chrome", std({ color: "#E4E6E8", metalness: 1, roughness: 0.1 }));
    this.slots.set("blackGlass", phys({ color: "#0E0F11", roughness: 0.08, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 }));
    this.slots.set("handle", std({ color: "#1E1E1F", metalness: 0.7, roughness: 0.45 }));
    this.slots.set("gola", std({ color: "#2C2D2F", metalness: 0.6, roughness: 0.4 }));
    this.slots.set("frame", std({ color: "#F4F3F0", roughness: 0.5 }));
    this.slots.set("glass", phys({ color: "#D6E6EC", roughness: 0.02, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false }));
    this.slots.set("sill", std({ color: "#E7E2D9", roughness: 0.4 }));
    this.slots.set("led", std({ color: "#FFF4DD", emissive: new THREE.Color("#FFD9A0"), emissiveIntensity: 0 }));
    this.slots.set("seat", phys({ color: "#B98C5F", roughness: 0.55, clearcoat: 0.3 }));
    this.slots.set("pendant", std({ color: "#1F2022", metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide }));
    this.slots.set("bulb", std({ color: "#FFF3DA", emissive: new THREE.Color("#FFD8A0"), emissiveIntensity: 0.2 }));
    this.slots.set("hob", phys({ color: "#FFFFFF", map: inductionTexture(), roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04 }));
    this.slots.set("dark", std({ color: "#1B1B1C", roughness: 0.55, metalness: 0.2 }));
  }

  get(slot: MatSlot | "bulb"): THREE.Material {
    return this.slots.get(slot)!;
  }

  /** Aplica (o actualiza) los acabados elegidos por el cliente. */
  apply(m: Materials) {
    const prev = this.current;
    this.current = { ...m };
    if (!prev || prev.front !== m.front) this.setFinish(this.get("front") as THREE.MeshPhysicalMaterial, findFinish(FRONT_FINISHES, m.front), "box");
    if (!prev || prev.countertop !== m.countertop) this.setFinish(this.get("counter") as THREE.MeshPhysicalMaterial, findFinish(COUNTERTOPS, m.countertop), "world");
    if (!prev || prev.floor !== m.floor) {
      this.setFinish(this.floor, findFinish(FLOORS, m.floor), "world");
    }
    if (!prev || prev.tile !== m.tile || prev.countertop !== m.countertop) {
      const tile = m.tile === "mismo-encimera" ? findFinish(COUNTERTOPS, m.countertop) : findFinish(TILES, m.tile);
      this.setFinish(this.tile, tile, "world");
    }
    if (!prev || prev.handle !== m.handle) {
      const h = this.get("handle") as THREE.MeshStandardMaterial;
      const brass = m.handle === "barra-laton" || m.handle === "pomo-laton";
      h.color.set(brass ? "#B8955B" : "#1E1E1F");
      h.metalness = brass ? 1 : 0.6;
      h.roughness = brass ? 0.3 : 0.5;
      h.needsUpdate = true;
    }
    // El zócalo acompaña al frente en acabados oscuros; en claros, aluminio oscuro.
    const plinth = this.get("plinth") as THREE.MeshStandardMaterial;
    const front = findFinish(FRONT_FINISHES, m.front);
    plinth.color.set(luminance(front.color) < 0.25 ? front.color : "#3A3B3D");
  }

  /** `uv`: "box" = UV 0..1 por cara; "world" = UV en cm (encimeras, suelos, paredes). */
  private setFinish(mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial, f: FinishOption, uv: "box" | "world") {
    const tex = finishTexture(f);
    mat.color.set(tex ? "#ffffff" : f.color);
    mat.roughness = f.roughness;
    mat.metalness = f.metalness ?? 0;
    if (mat instanceof THREE.MeshPhysicalMaterial) {
      mat.clearcoat = f.clearcoat ?? 0;
      mat.clearcoatRoughness = 0.15;
    }
    if (tex) {
      const map = tex.map.clone();
      map.needsUpdate = true;
      if (uv === "world") map.repeat.set(1 / tex.sizeCm, 1 / tex.sizeCm);
      mat.map = map;
      if (tex.bump) {
        const bump = tex.bump.clone();
        bump.needsUpdate = true;
        if (uv === "world") bump.repeat.set(1 / tex.sizeCm, 1 / tex.sizeCm);
        mat.bumpMap = bump;
        mat.bumpScale = 1.2;
      } else {
        mat.bumpMap = null;
      }
    } else {
      mat.map = null;
      mat.bumpMap = null;
    }
    mat.needsUpdate = true;
  }

  /** El suelo usa UV 0..1 en un plano: escalamos según el tamaño de la estancia. */
  fitFloor(lengthCm: number, widthCm: number) {
    const f = this.floor;
    if (!f.map || !this.current) return;
    const tex = finishTexture(findFinish(FLOORS, this.current.floor));
    if (!tex) return;
    f.map.repeat.set(lengthCm / tex.sizeCm, widthCm / tex.sizeCm);
  }

  setNight(on: boolean, k = on ? 1 : 0) {
    this.night = on;
    // En el showroom las paredes bajan a un greige de piedra para que los muebles destaquen.
    this.wall.color.set("#F1EDE6").lerp(WALL_SHOWROOM, 0.9 * k);
    this.reveal.color.set("#E9E4DB").lerp(WALL_SHOWROOM, 0.9 * k);
    (this.get("led") as THREE.MeshStandardMaterial).emissiveIntensity = 2.2 * k;
    (this.get("bulb") as THREE.MeshStandardMaterial).emissiveIntensity = 0.2 + 3 * k;
    const glass = this.get("glass") as THREE.MeshPhysicalMaterial;
    glass.color.set(on ? "#1E2A3D" : "#D6E6EC");
    glass.opacity = on ? 0.85 : 0.22;
  }

  get isNight() {
    return this.night;
  }

  dispose() {
    for (const m of this.slots.values()) disposeMaterial(m);
    for (const m of [this.wall, this.reveal, this.floor, this.tile, this.basin, this.hall, this.shadow]) disposeMaterial(m);
  }
}

function disposeMaterial(m: THREE.Material) {
  const any = m as THREE.MeshStandardMaterial;
  any.map?.dispose();
  any.bumpMap?.dispose();
  m.dispose();
}

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}
