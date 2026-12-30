import { beforeEach, describe, expect, it, vi } from "vitest";

const firebase = vi.hoisted(() => {
  const auth = { currentUser: null };
  return {
    auth,
    getApps: vi.fn(() => []),
    initializeApp: vi.fn(() => ({ name: "growth-test" })),
    getAuth: vi.fn(() => auth),
    setPersistence: vi.fn(async () => undefined),
    signInWithEmailAndPassword: vi.fn(async () => ({ user: { uid: "test-founder" } })),
  };
});

vi.mock("firebase/app", () => ({
  getApps: firebase.getApps,
  initializeApp: firebase.initializeApp,
}));

vi.mock("firebase/auth", () => ({
  browserLocalPersistence: "local",
  getAuth: firebase.getAuth,
  setPersistence: firebase.setPersistence,
  signInWithEmailAndPassword: firebase.signInWithEmailAndPassword,
}));

import { authErrorMessage, signIn } from "@/lib/growth/client";

describe("Founder Firebase sign-in client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    firebase.signInWithEmailAndPassword.mockResolvedValue({ user: { uid: "test-founder" } });
  });

  it("initializes persistent Firebase auth and sends the supplied credentials", async () => {
    await signIn("owner@example.net", "test-only-password");

    expect(firebase.initializeApp).toHaveBeenCalledOnce();
    expect(firebase.getAuth).toHaveBeenCalledOnce();
    expect(firebase.setPersistence).toHaveBeenCalledOnce();
    expect(firebase.signInWithEmailAndPassword).toHaveBeenCalledWith(
      firebase.auth,
      "owner@example.net",
      "test-only-password",
    );
  });

  it("shows a useful message for incorrect credentials", () => {
    expect(authErrorMessage({ code: "auth/invalid-credential" })).toBe(
      "E-mail ou mot de passe incorrect. Utilise le compte Fondateur et le mot de passe défini dans Firebase Authentication.",
    );
  });

  it("explains Firebase provider and authorized-domain configuration errors", () => {
    expect(authErrorMessage({ code: "auth/operation-not-allowed" })).toContain(
      "n’est pas activée dans Firebase Authentication",
    );
    expect(authErrorMessage({ code: "auth/unauthorized-domain" })).toContain(
      "msdigitalnetwork.site aux domaines autorisés",
    );
  });

  it("shows a useful message for offline or slow Firebase requests", () => {
    expect(authErrorMessage({ code: "auth/network-request-failed" })).toBe(
      "Connexion internet indisponible.",
    );
    expect(authErrorMessage(Object.assign(new Error("Firebase ne répond pas."), { code: "auth/timeout" }))).toBe(
      "Firebase ne répond pas.",
    );
  });
});
