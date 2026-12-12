import type { DesignRequest } from "../../schema/request";
import { DEFAULT_STANDARD_VALUES } from "../../schema/design";

const materials: DesignRequest["materials"] = {
  front: "blanco-roto",
  doorStyle: "lisa",
  handle: "barra-negra",
  countertop: "cuarzo-blanco",
  floor: "roble-claro",
  tile: "metro-blanco",
};

/** Cocina lineal de piso urbano: 3,60 × 2,40 m. */
export const linealRequest: DesignRequest = {
  room: {
    length: 360,
    width: 240,
    height: 260,
    openings: [
      { id: "V1", wall: "A", kind: "window", offset: 120, width: 100, height: 110, sill: 105 },
      { id: "P1", wall: "C", kind: "door", offset: 40, width: 80, height: 210, sill: 0 },
    ],
    utilities: {
      water: { wall: "A", offset: 170 },
      drain: { wall: "A", offset: 175 },
      extraction: { wall: "A", offset: 300 },
    },
  },
  standards: { ...DEFAULT_STANDARD_VALUES },
  brief: {
    layout: "lineal",
    appliances: { fridge: "integrated", oven: "under-counter", hob: "induction", hood: true, dishwasher: true, microwave: "upper", sink: "single" },
    budget: "6000-10000",
    comments: "",
  },
  materials,
};

/** Cocina en L: 4,00 × 3,00 m. */
export const lRequest: DesignRequest = {
  room: {
    length: 400,
    width: 300,
    height: 260,
    openings: [
      { id: "V1", wall: "A", kind: "window", offset: 140, width: 120, height: 120, sill: 100 },
      { id: "P1", wall: "C", kind: "door", offset: 260, width: 80, height: 210, sill: 0 },
    ],
    utilities: {
      water: { wall: "A", offset: 200 },
      drain: { wall: "A", offset: 205 },
      extraction: { wall: "B", offset: 160 },
    },
  },
  standards: { ...DEFAULT_STANDARD_VALUES },
  brief: {
    layout: "l",
    appliances: { fridge: "integrated", oven: "column", hob: "induction", hood: true, dishwasher: true, microwave: "column", sink: "single" },
    budget: "10000-15000",
    comments: "",
  },
  materials: { ...materials, front: "verde-salvia", doorStyle: "shaker", handle: "pomo-laton", countertop: "marmol-calacatta", tile: "zellige-arena" },
};

/** Cocina abierta con isla: 5,20 × 4,20 m. */
export const islaRequest: DesignRequest = {
  room: {
    length: 520,
    width: 420,
    height: 270,
    openings: [
      { id: "V1", wall: "A", kind: "window", offset: 220, width: 140, height: 120, sill: 105 },
      { id: "P1", wall: "C", kind: "door", offset: 60, width: 90, height: 210, sill: 0 },
    ],
    utilities: {
      water: { wall: "A", offset: 290 },
      drain: { wall: "A", offset: 295 },
      extraction: { wall: "A", offset: 120 },
    },
  },
  standards: { ...DEFAULT_STANDARD_VALUES },
  brief: {
    layout: "isla",
    appliances: { fridge: "freestanding", oven: "under-counter", hob: "gas", hood: true, dishwasher: true, microwave: "none", sink: "double" },
    budget: "15000-25000",
    comments: "",
  },
  materials: { ...materials, front: "azul-noche", doorStyle: "gola", handle: "sin-tirador", countertop: "granito-negro", floor: "porcelanico-gris", tile: "porcelanico-liso" },
};

export const sampleRequests = { lineal: linealRequest, l: lRequest, isla: islaRequest };
