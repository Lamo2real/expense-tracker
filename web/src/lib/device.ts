/** On an iPhone or iPad: opened from the home screen, not in a browser. */
export const onAppleHomeScreen = (navigator as { standalone?: boolean }).standalone === true;

// Storage can be blocked by the browser; then we simply do not remember.
export function remembered(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function remember(key: string, yes: boolean): void {
  try {
    if (yes) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // Not remembered.
  }
}
