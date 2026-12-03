export function firebaseAuthErrorText(err: unknown, fallback: string): string {
  const code =
    typeof err === "object" && err !== null && "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : "";

  switch (code) {
    case "auth/popup-blocked":
      return "Your browser blocked the Google sign-in popup. Allow popups for this site and try again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Google sign-in popup was closed before finishing. Try again.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized for Google sign-in in Firebase Authentication.";
    case "auth/operation-not-allowed":
      return "Google sign-in is not enabled in Firebase Authentication for this project.";
    case "auth/network-request-failed":
      return "Network error while contacting Google sign-in. Check your connection and try again.";
    case "auth/too-many-requests":
      return "Too many sign-in attempts. Wait a moment and try again.";
    case "auth/web-storage-unsupported":
      return "Your browser blocked storage needed for sign-in. Allow cookies/site data and try again.";
    default:
      return code ? `${fallback} (${code})` : fallback;
  }
}
