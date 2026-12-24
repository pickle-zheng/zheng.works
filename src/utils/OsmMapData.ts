import * as THREE from "three";

// The car in Car.ts is ~1:2.25 real-world scale (matching KMH_PER_MS = 3.6 * 2.25).
export const WORLD_SCALE = 2.25;
// 500m keeps surrounding streets in frame even when the exact geolocation
// point sits in a park or other open area with no buildings nearby.
export const DEFAULT_RADIUS_METERS = 500;

export type Point2D = [number, number]; // [x, z] in Three.js world units

export type OsmBuilding = {
  id: number;
  polygon: Point2D[];
  height: number; // world units
  kind: string;
};

export type OsmRoad = {
  id: number;
  points: Point2D[];
  width: number; // world units
  kind: string;
};

export type OsmArea = {
  id: number;
  polygon: Point2D[];
};

export type OsmNeighborhoodData = {
  lat: number;
  lon: number;
  radiusWorld: number;
  buildings: OsmBuilding[];
  roads: OsmRoad[];
  parks: OsmArea[];
  water: OsmArea[];
  gardens: OsmArea[];
};

export type GeocodingResult = {
  lat: number;
  lon: number;
  label: string;
};

export type SatelliteGroundData = {
  texture: THREE.CanvasTexture;
  width: number;
  depth: number;
  offsetX: number;
  offsetZ: number;
};

// Ordered fastest-first; public instances are intermittently overloaded (502/504),
// so we retry across mirrors with backoff in fetchOsmNeighborhood.
const OVERPASS_ENDPOINTS = [
  "https://overpass.openstreetmap.fr/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter"
];

const METERS_PER_DEG_LAT = 111_320;
const cache = new Map<string, OsmNeighborhoodData>();

export function projectLatLon(
  lat: number,
  lon: number,
  originLat: number,
  originLon: number
): Point2D {
  const cosLat = Math.cos((originLat * Math.PI) / 180);
  const metersEast = (lon - originLon) * METERS_PER_DEG_LAT * cosLat;
  const metersNorth = (lat - originLat) * METERS_PER_DEG_LAT;
  // +X = East, -Z = North in Three.js right-handed coordinates
  return [metersEast / WORLD_SCALE, -metersNorth / WORLD_SCALE];
}

function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function parseBuildingHeightMeters(
  id: number,
  tags: Record<string, string> | undefined
): number {
  if (tags?.height) {
    const parsed = parseFloat(tags.height);
    if (Number.isFinite(parsed) && parsed > 1.5) {
      return Math.min(parsed, 140);
    }
  }
  if (tags?.["building:levels"]) {
    const levels = parseFloat(tags["building:levels"]);
    if (Number.isFinite(levels) && levels > 0) {
      return Math.min(levels * 3.2, 140);
    }
  }
  // Deterministic varied low-poly height (6m - 14m) when OSM lacks height tags
  return 6 + seededRandom(id) * 8;
}

function roadWidthMeters(highway: string): number {
  switch (highway) {
    case "motorway":
    case "trunk":
      return 13;
    case "primary":
      return 10.5;
    case "secondary":
      return 9;
    case "tertiary":
      return 7.5;
    case "residential":
    case "unclassified":
    case "living_street":
      return 6;
    case "service":
      return 4;
    case "footway":
    case "path":
    case "cycleway":
    case "pedestrian":
      return 2.4;
    default:
      return 5.5;
  }
}

type LatLon = { lat: number; lon: number };

type OverpassMember = {
  type: string;
  ref?: number;
  role?: string;
  geometry?: LatLon[];
};

type OverpassElement = {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  geometry?: LatLon[];
  members?: OverpassMember[];
  tags?: Record<string, string>;
};

function isParkTags(tags: Record<string, string>): boolean {
  return (
    tags.leisure === "park" ||
    tags.landuse === "grass" ||
    tags.landuse === "meadow" ||
    tags.landuse === "recreation_ground" ||
    tags.landuse === "forest" ||
    tags.landuse === "park"
  );
}

// Stitch relation outer-member ways into closed rings (by matching endpoints).
function stitchRings(members: OverpassMember[]): LatLon[][] {
  const rings: LatLon[][] = [];
  const pool = members
    .filter((m) => m.geometry && m.geometry.length >= 2)
    .map((m) => [...(m.geometry as LatLon[])]);

  const samePoint = (a: LatLon, b: LatLon) =>
    Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7;

  while (pool.length > 0) {
    const ring = pool.shift() as LatLon[];
    let extended = true;
    while (extended && pool.length > 0) {
      extended = false;
      const end = ring[ring.length - 1];
      const start = ring[0];
      for (let i = 0; i < pool.length; i++) {
        const cand = pool[i];
        if (samePoint(cand[0], end)) {
          ring.push(...cand.slice(1));
          pool.splice(i, 1);
          extended = true;
          break;
        }
        if (samePoint(cand[cand.length - 1], end)) {
          ring.push(...[...cand].reverse().slice(1));
          pool.splice(i, 1);
          extended = true;
          break;
        }
        if (samePoint(cand[cand.length - 1], start)) {
          ring.unshift(...cand.slice(0, -1));
          pool.splice(i, 1);
          extended = true;
          break;
        }
        if (samePoint(cand[0], start)) {
          ring.unshift(...[...cand].reverse().slice(0, -1));
          pool.splice(i, 1);
          extended = true;
          break;
        }
      }
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

function parseOverpassResponse(
  json: { elements?: OverpassElement[] },
  lat: number,
  lon: number,
  radiusMeters: number
): OsmNeighborhoodData {
  const buildings: OsmBuilding[] = [];
  const roads: OsmRoad[] = [];
  const parks: OsmArea[] = [];
  const water: OsmArea[] = [];
  const gardens: OsmArea[] = [];

  const toPoints = (geom: LatLon[]): Point2D[] =>
    geom.map((p) => projectLatLon(p.lat, p.lon, lat, lon));

  const pushBuilding = (id: number, polygon: Point2D[], tags?: Record<string, string>) => {
    if (polygon.length < 3) return;
    buildings.push({
      id,
      polygon,
      height: parseBuildingHeightMeters(id, tags) / WORLD_SCALE,
      kind: tags?.building ?? "yes"
    });
  };

  for (const el of json.elements ?? []) {
    const tags = el.tags;
    if (!tags) continue;

    if (el.type === "way" && el.geometry && el.geometry.length >= 2) {
      const pts = toPoints(el.geometry);
      if (tags.building) {
        pushBuilding(el.id, pts, tags);
      } else if (tags.highway) {
        roads.push({
          id: el.id,
          points: pts,
          width: roadWidthMeters(tags.highway) / WORLD_SCALE,
          kind: tags.highway
        });
      } else if (tags.natural === "water") {
        if (pts.length >= 3) water.push({ id: el.id, polygon: pts });
      } else if (isParkTags(tags)) {
        if (pts.length >= 3) parks.push({ id: el.id, polygon: pts });
      } else if (tags.leisure === "garden") {
        if (pts.length >= 3) gardens.push({ id: el.id, polygon: pts });
      }
    } else if (el.type === "relation" && el.members) {
      // Many buildings/parks/water are multipolygon relations, not ways.
      const outers = el.members.filter(
        (m) => !m.role || m.role === "outer" || m.role === ""
      );
      const rings = stitchRings(outers);
      rings.forEach((ring, i) => {
        const pts = toPoints(ring);
        const id = el.id * 10 + i;
        if (tags.building) {
          pushBuilding(id, pts, tags);
        } else if (tags.natural === "water") {
          if (pts.length >= 3) water.push({ id, polygon: pts });
        } else if (isParkTags(tags)) {
          if (pts.length >= 3) parks.push({ id, polygon: pts });
        } else if (tags.leisure === "garden") {
          if (pts.length >= 3) gardens.push({ id, polygon: pts });
        }
      });
    }
  }

  return {
    lat,
    lon,
    radiusWorld: radiusMeters / WORLD_SCALE,
    buildings,
    roads,
    parks,
    water,
    gardens
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOsmNeighborhood(
  lat: number,
  lon: number,
  radiusMeters = DEFAULT_RADIUS_METERS
): Promise<OsmNeighborhoodData> {
  const key = `v2:${lat.toFixed(4)},${lon.toFixed(4)},${radiusMeters}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const query = `[out:json][timeout:25];
(
  way["building"](around:${radiusMeters},${lat},${lon});
  relation["building"](around:${radiusMeters},${lat},${lon});
  way["highway"](around:${radiusMeters},${lat},${lon});
  way["leisure"="park"](around:${radiusMeters},${lat},${lon});
  relation["leisure"="park"](around:${radiusMeters},${lat},${lon});
  way["landuse"~"^(grass|meadow|recreation_ground|forest|park)$"](around:${radiusMeters},${lat},${lon});
  relation["landuse"~"^(grass|meadow|recreation_ground|forest|park)$"](around:${radiusMeters},${lat},${lon});
  way["natural"="water"](around:${radiusMeters},${lat},${lon});
  relation["natural"="water"](around:${radiusMeters},${lat},${lon});
  way["leisure"="garden"](around:${radiusMeters},${lat},${lon});
  relation["leisure"="garden"](around:${radiusMeters},${lat},${lon});
);
out geom;`;

  let lastError: unknown = null;

  // Two rounds across all mirrors with a short backoff between rounds:
  // public Overpass instances intermittently return 502/504 when at capacity.
  for (let round = 0; round < 2; round++) {
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const response = await fetchWithTimeout(
          endpoint,
          {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: `data=${encodeURIComponent(query)}`
          },
          30_000
        );
        if (!response.ok) {
          throw new Error(`Overpass HTTP ${response.status}`);
        }
        const json = (await response.json()) as {
          elements?: OverpassElement[];
        };
        if (!json.elements) {
          throw new Error("Overpass response missing elements");
        }
        const result = parseOverpassResponse(json, lat, lon, radiusMeters);
        cache.set(key, result);
        return result;
      } catch (error) {
        lastError = error;
      }
    }
    if (round === 0) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Failed to load OpenStreetMap data");
}

export async function searchLocation(
  query: string
): Promise<GeocodingResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(
    trimmed
  )}`;
  const response = await fetch(url, {
    headers: { Accept: "application/json" }
  });
  if (!response.ok) {
    throw new Error(`Geocoding HTTP ${response.status}`);
  }
  const items = (await response.json()) as Array<{
    lat: string;
    lon: string;
    display_name: string;
  }>;
  return items.map((item) => ({
    lat: parseFloat(item.lat),
    lon: parseFloat(item.lon),
    label: item.display_name
  }));
}

function latLonToTile(lat: number, lon: number, zoom: number) {
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return { x, y };
}

function tileToLatLon(x: number, y: number, zoom: number) {
  const n = 2 ** zoom;
  const lon = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lat, lon };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load tile ${url}`));
    img.src = url;
  });
}

export async function loadSatelliteGroundTexture(
  lat: number,
  lon: number
): Promise<SatelliteGroundData | null> {
  const zoom = 17;
  const center = latLonToTile(lat, lon, zoom);
  const grid = 3; // 3x3 tiles (~700-900m span at mid-latitudes)
  const tileSize = 256;
  const canvas = document.createElement("canvas");
  canvas.width = tileSize * grid;
  canvas.height = tileSize * grid;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const startX = center.x - 1;
  const startY = center.y - 1;

  const jobs: Promise<void>[] = [];
  for (let dy = 0; dy < grid; dy++) {
    for (let dx = 0; dx < grid; dx++) {
      const tx = startX + dx;
      const ty = startY + dy;
      const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`;
      jobs.push(
        loadImage(url)
          .then((img) => {
            ctx.drawImage(img, dx * tileSize, dy * tileSize, tileSize, tileSize);
          })
          .catch(() => {
            // Leave tile blank if one fails
          })
      );
    }
  }
  await Promise.all(jobs);

  const nw = tileToLatLon(startX, startY, zoom);
  const se = tileToLatLon(startX + grid, startY + grid, zoom);
  const [minX, minZ] = projectLatLon(nw.lat, nw.lon, lat, lon);
  const [maxX, maxZ] = projectLatLon(se.lat, se.lon, lat, lon);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  return {
    texture,
    width: Math.abs(maxX - minX),
    depth: Math.abs(maxZ - minZ),
    offsetX: (minX + maxX) / 2,
    offsetZ: (minZ + maxZ) / 2
  };
}
