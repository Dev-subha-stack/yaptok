export function firebaseAuthErrorText(err: unknown, fallback: string): string {
  const code =
    typeof err === "object" && err !== null && "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : "";

  switch (code) {
    case "auth/invalid-email":
      return "Enter a valid email address.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Wrong email or password.";
    case "auth/email-already-in-use":
      return "There is already an account with that email. Sign in instead.";
    case "auth/weak-password":
      return "Use a stronger password (at least 8 characters).";
    case "auth/missing-password":
      return "Enter your password.";
    case "auth/missing-email":
      return "Enter your email address.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/popup-blocked":
      return "Your browser blocked the sign-in popup. Allow popups for this site and try again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Sign-in popup was closed before finishing. Try again.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized in Firebase Authentication.";
    case "auth/operation-not-allowed":
      return "That sign-in method is not enabled in Firebase Authentication for this project yet.";
    case "auth/network-request-failed":
      return "Network error while contacting authentication. Check your connection and try again.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a moment and try again.";
    case "auth/web-storage-unsupported":
      return "Your browser blocked storage needed for sign-in. Allow cookies/site data and try again.";
    default:
      return code ? `${fallback} (${code})` : fallback;
  }
}
