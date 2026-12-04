export function deepOverlay(dst, overlay) {
  for (const k of Object.keys(overlay)) {
    if (dst[k] == undefined) {
      dst[k] = JSON.parse(JSON.stringify(overlay[k]));
    } else if (typeof (dst[k]) == 'object' && typeof (overlay[k]) == 'object') {
      deepOverlay(dst[k], overlay[k]);
    } else {
      dst[k] = overlay[k];
    }
  }
}
