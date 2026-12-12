export const TEMPLATE_LIBRARY_WIDTH_KEY = 'openathlete_template_library_width';

/** In pixels: 20rem, the width the panel always had */
export const TEMPLATE_LIBRARY_DEFAULT_WIDTH = 320;
export const TEMPLATE_LIBRARY_MIN_WIDTH = 256;
export const TEMPLATE_LIBRARY_MAX_WIDTH = 640;

/** The panel never takes more than half the window, so the calendar stays usable */
export const maxTemplateLibraryWidth = (viewportWidth: number) =>
  Math.max(
    TEMPLATE_LIBRARY_MIN_WIDTH,
    Math.min(TEMPLATE_LIBRARY_MAX_WIDTH, Math.floor(viewportWidth / 2)),
  );

export const clampTemplateLibraryWidth = (
  width: number,
  viewportWidth: number,
) => {
  if (!Number.isFinite(width)) return TEMPLATE_LIBRARY_DEFAULT_WIDTH;
  return Math.round(
    Math.min(
      maxTemplateLibraryWidth(viewportWidth),
      Math.max(TEMPLATE_LIBRARY_MIN_WIDTH, width),
    ),
  );
};

// The width belongs to this device's viewer; storage may be missing or
// blocked (private window, previews), which only loses the preference
export const readTemplateLibraryWidth = () => {
  try {
    const stored = Number(localStorage.getItem(TEMPLATE_LIBRARY_WIDTH_KEY));
    return stored > 0 ? stored : TEMPLATE_LIBRARY_DEFAULT_WIDTH;
  } catch {
    return TEMPLATE_LIBRARY_DEFAULT_WIDTH;
  }
};

export const writeTemplateLibraryWidth = (width: number) => {
  try {
    if (width === TEMPLATE_LIBRARY_DEFAULT_WIDTH) {
      localStorage.removeItem(TEMPLATE_LIBRARY_WIDTH_KEY);
    } else {
      localStorage.setItem(TEMPLATE_LIBRARY_WIDTH_KEY, String(width));
    }
  } catch {
    // Kept for this visit only
  }
};

/** Keyboard steps of the resize handle, as on a slider */
export const TEMPLATE_LIBRARY_WIDTH_STEP = 16;
