import { describe, expect, it } from "vitest";

import { mailHeaders, sendAsRoles } from "@/lib/mail-identity";
import { safeCardAuthRedirect } from "@/lib/shop-payment-client";

const GMAIL = "msdigitalnetworkofficiel@gmail.com";

describe("identité d'expéditeur MS Digital Network", () => {
  it("garde la boîte Gmail réelle dans From tant que l'alias n'est pas validé", () => {
    expect(mailHeaders("noreply", GMAIL, "")).toEqual([
      `From: MS DIGITAL NETWORK <${GMAIL}>`,
      "Reply-To: support@msdigitalnetwork.site",
      "Auto-Submitted: auto-generated",
    ]);
  });

  it("utilise l'adresse professionnelle quand le rôle est listé dans MAIL_SEND_AS", () => {
    expect(mailHeaders("noreply", GMAIL, "noreply")[0]).toBe(
      "From: MS DIGITAL NETWORK <noreply@msdigitalnetwork.site>",
    );
    expect(mailHeaders("officiel", GMAIL, "all")).toEqual([
      "From: MS DIGITAL NETWORK OFFICIEL <officiel@msdigitalnetwork.site>",
      "Reply-To: officiel@msdigitalnetwork.site",
    ]);
    expect(mailHeaders("support", GMAIL, "noreply")).toEqual([
      `From: SUPPORT MS DIGITAL NETWORK <${GMAIL}>`,
      "Reply-To: support@msdigitalnetwork.site",
    ]);
  });

  it("ignore les rôles inconnus de MAIL_SEND_AS", () => {
    expect([...sendAsRoles("admin, Support ;inconnu")]).toEqual(["support"]);
  });
});

describe("lien de la page du code OTP (3-D Secure)", () => {
  it("accepte la page HTTPS de la banque, hors komipay.com", () => {
    expect(safeCardAuthRedirect("https://acs.banque-exemple.com/3ds/otp?id=1")).toBe(true);
    expect(safeCardAuthRedirect("https://www.komipay.com/auth/abc")).toBe(true);
  });

  it("refuse HTTP, les identifiants dans l'adresse et les ports inhabituels", () => {
    expect(safeCardAuthRedirect("http://acs.banque-exemple.com/otp")).toBe(false);
    expect(safeCardAuthRedirect("https://user:pass@acs.banque-exemple.com/otp")).toBe(false);
    expect(safeCardAuthRedirect("https://acs.banque-exemple.com:8443/otp")).toBe(false);
    expect(safeCardAuthRedirect("javascript:alert(1)")).toBe(false);
  });
});
