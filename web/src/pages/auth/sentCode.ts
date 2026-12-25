/** The code itself is never saved, only what the screen that asks for it needs. */
export interface SentCode { email: string; name: string; joining: boolean; at: number }

const KEY = "code-sent";
const CODE_MS = 10 * 60_000; // as long as the server accepts the code

// localStorage, because a phone can close an app on the home screen while the person reads the email, and that empties
// sessionStorage. Storage can also be blocked; then a reload starts from the beginning.
export function saveSentCode(sent: SentCode): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(sent));
  } catch {
    // Not remembered.
  }
}

/** The code that is still waiting to be typed. An old one is removed. */
export function loadSentCode(): SentCode | null {
  try {
    const sent = JSON.parse(localStorage.getItem(KEY) ?? "null") as SentCode | null;
    const age = Date.now() - (sent?.at ?? NaN);
    if (age >= 0 && age < CODE_MS) return sent;
  } catch {
    // Blocked or damaged.
  }
  forgetSentCode();
  return null;
}

export function forgetSentCode(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was saved.
  }
}
