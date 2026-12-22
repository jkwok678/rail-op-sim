export const DEFAULT_MIN_ZOOM = 0.25;
export const DEFAULT_MAX_ZOOM = 1.5;
export const DEFAULT_ZOOM = 1.0;
/** why: RailOS has one zoomed-out view, at a quarter size. Ours is continuous, so half size is where crossing art stops being easy to read. */
export const ZOOMED_OUT = 0.5;
/** why: a wheel notch scales the current zoom; a fixed step would feel different at each zoom. */
export const ZOOM_FACTOR = 1.1;
/** why: buttons add a fixed step, unlike the wheel's scale. */
export const ZOOM_BUTTON_STEP = 0.1;
/** why: finer than the button step, so the slider can sit between button stops. */
export const ZOOM_SLIDER_STEP = 0.01;
