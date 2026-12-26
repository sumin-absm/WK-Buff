export function showExpiryAlert(remaining: number, seconds: number, waiting = false) {
  return !waiting && seconds > 0 && remaining > 0 && Number.isFinite(remaining) && remaining <= seconds * 1000;
}
