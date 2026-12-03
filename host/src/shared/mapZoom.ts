// How far the Map's board is zoomed. The person's zoom of each project is this computer's: it is kept in config.json,
// beside the known project's entry, never in the project. 1 is 100 %, which is not kept.

export const MIN_ZOOM = 0.2
export const MAX_ZOOM = 1.5

/** A zoom as it may be kept. */
export const isMapZoom = (value: unknown): value is number => typeof value === 'number' && value >= MIN_ZOOM && value <= MAX_ZOOM
