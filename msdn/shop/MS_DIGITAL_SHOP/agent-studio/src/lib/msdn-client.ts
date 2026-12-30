// Authentification directe du navigateur auprès de Firebase (MS DIGITAL NETWORK). Le mot de passe ne passe pas par nos serveurs.
export async function msdnPasswordSignIn(
  apiKey: string,
  email: string,
  password: string,
): Promise<string> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const json = (await res.json().catch(() => ({}))) as {
    idToken?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.idToken) {
    const code = json.error?.message ?? "";
    if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/.test(code))
      throw new Error("E-mail ou mot de passe MSDN incorrect.");
    if (/TOO_MANY_ATTEMPTS/.test(code)) throw new Error("Trop de tentatives. Réessayez plus tard.");
    if (/USER_DISABLED/.test(code)) throw new Error("Ce compte MSDN est désactivé.");
    throw new Error("Connexion MS DIGITAL NETWORK impossible pour le moment.");
  }
  return json.idToken;
}
