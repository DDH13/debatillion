/**
 * The Ascent: the play screen's backdrop climbs through the house as the round's votes add up,
 * like Krillion's shrimp sinking deeper. Floor, public gallery, rafters, clock tower, night sky.
 *
 * Progress is the square root of the share of the maximum, so ordinary totals still move the
 * scene: a straight share would leave most rounds on the floor.
 */

export interface Zone {
  key: string;
  label: string;
  /** Progress (0–1) at which this zone begins. */
  from: number;
}

export const ZONES: Zone[] = [
  { key: "floor", label: "FLOOR", from: 0 },
  { key: "gallery", label: "GALLERY", from: 0.25 },
  { key: "rafters", label: "RAFTERS", from: 0.5 },
  { key: "tower", label: "TOWER", from: 0.72 },
  { key: "sky", label: "SKY", from: 0.9 },
];

/** Fireworks go up once the climb reaches this far. */
export const FIREWORKS_FROM = 0.9;

export function ascentProgress(total: number, max: number): number {
  if (!(max > 0) || !(total > 0)) return 0;
  return Math.sqrt(Math.min(1, total / max));
}

export function zoneAt(progress: number): Zone {
  let zone = ZONES[0];
  for (const z of ZONES) if (progress >= z.from) zone = z;
  return zone;
}

/**
 * How far through the zones the climb is, from 0 (bottom of the floor) to ZONES.length (top
 * of the sky). Each zone spans one unit, however wide its share of the progress.
 */
export function zoneSpan(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  for (let i = ZONES.length - 1; i >= 0; i--) {
    const from = ZONES[i].from;
    if (p >= from) {
      const to = i + 1 < ZONES.length ? ZONES[i + 1].from : 1;
      return i + (to > from ? (p - from) / (to - from) : 1);
    }
  }
  return 0;
}

/** Height of the rail's marker, 0–1: each zone gets an equal band. */
export function railPosition(progress: number): number {
  return zoneSpan(progress) / ZONES.length;
}

/** Which screen of the backdrop is in view: 0 = floor … ZONES.length - 1 = sky (held there). */
export function sceneLevel(progress: number): number {
  return Math.min(ZONES.length - 1, zoneSpan(progress));
}
