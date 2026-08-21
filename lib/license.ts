import { LICENSE_STORAGE_KEY } from "./constants";

export function isUnlocked(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(LICENSE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export type RedeemResult = { ok: true } | { ok: false; error: string };

/** Verifies a Gumroad license key via our server-side proxy and, on success, unlocks locally. */
export async function redeemLicenseKey(licenseKey: string): Promise<RedeemResult> {
  if (!licenseKey.trim()) {
    return { ok: false, error: "Enter a license key first." };
  }
  try {
    const res = await fetch("/api/verify-license", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ licenseKey: licenseKey.trim() }),
    });
    const data: { unlocked?: boolean; error?: string } = await res.json();
    if (data.unlocked) {
      try {
        window.localStorage.setItem(LICENSE_STORAGE_KEY, "true");
      } catch {
        // localStorage unavailable (private mode etc.) — unlock still applies for this session's exports.
      }
      return { ok: true };
    }
    return { ok: false, error: data.error ?? "That license key wasn't recognized." };
  } catch {
    return { ok: false, error: "Couldn't reach the license server. Check your connection and try again." };
  }
}
