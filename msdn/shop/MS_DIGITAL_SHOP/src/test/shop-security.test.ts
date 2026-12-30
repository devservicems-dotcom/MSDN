import { describe, it, expect } from "vitest";
import fragment from "../../firebase/shop.rules.fragment.json";
import fullRules from "../../firebase/database.rules.json";
import { safePaymentRedirect } from "@/lib/shop-payment-client";

describe("Firebase financial security", () => {
  const rules = fragment.msdn_v3_shop_node;
  it("keeps the standalone shop rules identical to the deployed subtree", () => {
    expect(fullRules.rules.msdn.v3.shop).toEqual(rules);
  });
  it("allows anonymous visitors to read the public Marketplace listings only", () => {
    expect(fullRules.rules.msdn.v3.publicMarketplace[".read"]).toBe(true);
    expect(fullRules.rules.msdn.v3.publicMarketplace[".write"]).toContain("auth != null");
    expect(fullRules.rules.msdn.v3.publicMarketplace.$id[".write"]).toContain("auth != null");
  });
  it("does not allow clients to write payment confirmation", () => {
    expect(rules.payments.$uid[".write"]).toBe("false");
  });
  it("does not allow users to buy their own badge by editing data", () => {
    expect(rules.badges[".write"]).toBe("false");
  });
  it("does not allow sellers to mark unpaid orders paid", () => {
    expect(rules.sellerOrders.$seller.$id[".write"]).toBe("false");
    expect(rules.sellerOrders.$seller.$id.status[".write"]).toContain(
      "data.val() === 'paid' && newData.val() === 'delivered'",
    );
  });
  it("does not expose a purchased file through a public database URL", () => {
    expect(rules.productFiles.$id[".validate"]).toContain("!newData.child('url').exists()");
  });
  it("allows only the non-banned owner of a product's store to save private file metadata", () => {
    const writeRule = rules.productFiles.$id[".write"];
    expect(writeRule).toContain("root.child('msdn/v3/users/'+auth.uid+'/banned').val() !== true");
    expect(writeRule).toContain(
      "root.child('msdn/v3/shop/products/'+$id+'/sellerUid').val() === auth.uid",
    );
    expect(writeRule).toContain("root.child('msdn/v3/shop/stores/'+");
    expect(writeRule).toContain("newData.child('sellerUid').val() === auth.uid");
    expect(fullRules.rules.msdn.v3.shop.productFiles.$id[".write"]).toBe(writeRule);
  });
  it("permits the first free store, but requires VIP or confirmed entitlement for another store", () => {
    const writeRule = rules.stores.$uid[".write"];
    expect(writeRule).toContain("!data.exists() && $uid === auth.uid");
    expect(writeRule).toContain("!root.child('msdn/v3/shop/stores/'+auth.uid).exists()");
    expect(writeRule).toContain("shopCreation/status').val() === 'paid'");
    expect(writeRule).toContain("newData.child('ownerUid').val() === auth.uid");
  });
  it("restricts product writes to the owning store without allowing moderation changes", () => {
    const writeRule = rules.products.$id[".write"];
    expect(writeRule).toContain("root.child('msdn/v3/shop/stores/'+newData.child('storeId').val()+'/ownerUid').val() === auth.uid");
    expect(writeRule).toContain("data.child('moderationStatus').val() !== 'blocked'");
    expect(writeRule).toContain("newData.child('moderationStatus').val() === data.child('moderationStatus').val()");
  });
});
describe("official checkout redirects", () => {
  it("accepts an official MoneyFusion checkout", () => {
    expect(safePaymentRedirect("https://payin.moneyfusion.net/shop/token/pay/item")).toBe(true);
  });
  it("refuses lookalike hosts and non-HTTPS", () => {
    expect(safePaymentRedirect("https://komipay.com.evil.example/pay")).toBe(false);
    expect(safePaymentRedirect("http://www.komipay.com/pay")).toBe(false);
  });
});
