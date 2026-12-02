/**
 * Optionele locatie voor de QR-check-in. Geeft null als de browser geen
 * locatie heeft, de speler weigert of het te lang duurt — inchecken werkt
 * dan gewoon, alleen zonder afstandscontrole.
 */
export function getOptionalLocation(timeoutMs = 6000): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs + 500);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}
