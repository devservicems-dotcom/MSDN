import type { ReactElement } from "react";
import { z } from "zod";
import type { DataSnapshot } from "firebase/database";
import { FirebaseError } from "firebase/app";
import type { PaymentRecord } from "@/lib/payment-logic";
import { paymentRecordSchema } from "@/lib/shop-state";
import type { MoneyRequest, ReportRow, Ticket } from "@/lib/shop-records";
import {
  moneyRequestSchema,
  profileSchema,
  reportSchema,
  staffSchema,
  storeRowSchema,
  ticketSchema,
} from "@/lib/shop-records";
import {
  noCleanup,
  snapshotEntries,
  snapshotGroups,
  snapshotValue,
  snapshotValues,
} from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { EmailAuthProvider, reauthenticateWithCredential } from "firebase/auth";
import { onValue, ref, update } from "firebase/database";
import { BadgeCheck, Search, ShieldCheck, Store, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { auth, db, SHOP_ROOT } from "@/lib/firebase";
import { ADMIN_UID, fcfa, hasVerifiedBadge, sortedBy, textOr } from "@/lib/shop-logic";
import { paymentStatusLabel, providerLabel, purposeLabel } from "@/lib/shop-labels";
import { orderAction } from "@/lib/shop-orders-client";
import { ClaimsAdmin } from "./OrderTracking";
import { notifyEvent } from "@/lib/shop-notify-client";
import { useShop } from "./ShopContext";
import { useProducts } from "./useProducts";
import { Empty } from "./Catalog";
import { synchronizeProduct } from "@/lib/shop-sync-client";

type AdminTicket = Ticket & { uid: string };
type FinRow = MoneyRequest & { uid: string };
const FIN_STATUS = new Map([
  ["pending", "En attente"],
  ["approved", "Approuvé"],
  ["paid", "Versé / remboursé"],
  ["rejected", "Refusé"],
]);
function flattenRequests(snapshot: DataSnapshot): Array<FinRow> {
  return sortedBy(
    snapshotGroups(snapshot, moneyRequestSchema).map(([uid, r]) => Object.assign(r, { uid })),
    (a, b) => b.createdAt - a.createdAt,
  );
}
type StoreRow = z.infer<typeof storeRowSchema> & { storeId: string };
const STORE_STATUS = new Map([
  ["published", "Publiée"],
  ["paused", "En pause"],
  ["draft", "Brouillon"],
]);
interface MemberRow {
  uid: string;
  email?: string | undefined;
  name?: string | undefined;
  createdAt?: number | undefined;
}
async function setStaffRole(uid: string, nextRole: string) {
  if (!uid) {
    return;
  }
  try {
    await update(ref(db(), SHOP_ROOT), {
      [`staff/${uid}`]: nextRole ? { uid, role: nextRole, updatedAt: Date.now() } : null,
      [`audit/${pushId()}`]: {
        actorUid: ADMIN_UID,
        action: nextRole ? "staff_set" : "staff_remove",
        targetUid: uid,
        role: nextRole,
        createdAt: Date.now(),
      },
    });
    toast.success(nextRole ? "Rôle enregistré" : "Membre retiré");
  } catch {
    toast.error("Modification refusée");
  }
}

async function changeBadge(uid: string, password: string): Promise<boolean> {
  const currentUser = auth().currentUser;
  if (!currentUser || currentUser.uid !== ADMIN_UID) {
    toast.error("Seul l'administrateur peut changer le badge.");
    return false;
  }
  if (!password.trim()) {
    return false;
  }
  const hasPassword = currentUser.providerData.some((x) => x.providerId === "password");
  // Accounts opened via the MSDN direct link (custom token) have no password to re-check.
  if (hasPassword && currentUser.email !== null && currentUser.email !== "") {
    try {
      await reauthenticateWithCredential(
        currentUser,
        EmailAuthProvider.credential(currentUser.email.trim(), password.trim()),
      );
    } catch (error) {
      const code = error instanceof FirebaseError ? error.code : "";
      toast.error(
        code === "auth/too-many-requests"
          ? "Trop d'essais. Patientez quelques minutes."
          : code === "auth/network-request-failed"
            ? "Pas de connexion internet."
            : "Mot de passe incorrect. Utilisez le mot de passe de votre compte MSDN.",
      );
      return false;
    }
  }
  const result = await orderAction({ action: "badge", uid });
  if (result.ok) {
    toast.success(result.message);
  } else {
    toast.error(`Badge non enregistré : ${result.message}`);
  }
  return result.ok;
}

async function moderate(id: string, blocked: boolean) {
  try {
    await update(ref(db(), SHOP_ROOT), {
      [`products/${id}/moderationStatus`]: blocked ? "blocked" : "approved",
      [`products/${id}/active`]: !blocked,
      [`audit/${pushId()}`]: {
        actorUid: ADMIN_UID,
        action: blocked ? "block_product" : "approve_product",
        productId: id,
        createdAt: Date.now(),
      },
    });
    await synchronizeProduct(id).catch(() =>
      toast.warning("Modération enregistrée ; synchronisation MSDN à reprendre."),
    );
    toast.success("Modération enregistrée");
  } catch {
    toast.error("Modération refusée");
  }
}

async function resolveReport(r: ReportRow) {
  try {
    await update(ref(db(), `${SHOP_ROOT}/reports/${r.id}`), {
      status: "resolved",
      resolvedAt: Date.now(),
    });
    toast.success("Signalement traité");
    if (r.reporterUid !== undefined && r.reporterUid !== "") {
      void notifyEvent("report_resolved", r.reporterUid);
    }
  } catch {
    toast.error("Mise à jour refusée");
  }
}

const ADMIN_TABS = ["stores", "reports", "products", "claims", "payments", "support", "finance", "team", "members"];
function adminTabFromUrl(): string {
  const asked = new URLSearchParams(window.location.search).get("onglet") ?? "";
  return ADMIN_TABS.includes(asked) ? asked : "stores";
}

export function AdminView(): ReactElement | null {
  const { user, badges } = useShop();
  const { products } = useProducts();
  const isAdmin = user?.uid === ADMIN_UID;
  const [role, setRole] = useState("");
  const isModerator = role === "moderator";
  const [staff, setStaff] = useState<Array<{ uid: string; role: string }>>([]);
  const [newStaffUid, setNewStaffUid] = useState("");
  const [newStaffRole, setNewStaffRole] = useState("moderator");
  const [stores, setStores] = useState<Array<StoreRow>>([]);
  const [reports, setReports] = useState<Array<ReportRow>>([]);
  const [refunds, setRefunds] = useState<Array<FinRow>>([]);
  const [withdrawals, setWithdrawals] = useState<Array<FinRow>>([]);
  const [affiliateWithdrawals, setAffiliateWithdrawals] = useState<Array<FinRow>>([]);
  const [tickets, setTickets] = useState<Array<AdminTicket>>([]);
  const [payments, setPayments] = useState<Array<PaymentRecord>>([]);
  const [memberQuery, setMemberQuery] = useState("");
  const [badgeTarget, setBadgeTarget] = useState<{ uid: string; name: string } | null>(null);
  const [badgePassword, setBadgePassword] = useState("");
  const [badgeBusy, setBadgeBusy] = useState(false);
  const [members, setMembers] = useState<Array<MemberRow>>([]);
  const [reply, setReply] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!isAdmin && !isModerator) {
      return noCleanup;
    }
    const stopTickets = onValue(
      ref(db(), `${SHOP_ROOT}/support`),
      (s) => {
        setTickets(snapshotGroups(s, ticketSchema).map(([uid, t]) => Object.assign(t, { uid })));
      },
      () => {
        setTickets([]);
      },
    );
    const stopPayments = onValue(
      ref(db(), `${SHOP_ROOT}/payments`),
      (s) => {
        setPayments(
          sortedBy(
            snapshotGroups(s, paymentRecordSchema).map(([, payment]) => payment),
            (a, b) => b.createdAt - a.createdAt,
          ),
        );
      },
      () => {
        setPayments([]);
      },
    );
    const stopStores = onValue(
      ref(db(), `${SHOP_ROOT}/stores`),
      (s) => {
        setStores(
          sortedBy(
            snapshotEntries(s, storeRowSchema).map(([storeId, store]) =>
              Object.assign(store, { storeId }),
            ),
            (a, b) => (b.name ?? "").localeCompare(a.name ?? ""),
          ),
        );
      },
      () => {
        setStores([]);
      },
    );
    const stopMembers = isAdmin
      ? onValue(
          ref(db(), `${SHOP_ROOT}/profiles`),
          (s) => {
            setMembers(
              sortedBy(
                snapshotEntries(s, profileSchema).map(([uid, profile]) =>
                  Object.assign(profile, { uid }),
                ),
                (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0),
              ),
            );
          },
          () => {
            setMembers([]);
          },
        )
      : noCleanup;
    const stopReports = onValue(
      ref(db(), `${SHOP_ROOT}/reports`),
      (s) => {
        setReports(sortedBy(snapshotValues(s, reportSchema), (a, b) => b.createdAt - a.createdAt));
      },
      () => {
        setReports([]);
      },
    );
    const stopStaff = isAdmin
      ? onValue(
          ref(db(), `${SHOP_ROOT}/staff`),
          (s) => {
            setStaff(snapshotEntries(s, staffSchema).map(([uid, v]) => ({ uid, role: v.role })));
          },
          () => {
            setStaff([]);
          },
        )
      : noCleanup;
    const stopRefunds = isAdmin
      ? onValue(
          ref(db(), `${SHOP_ROOT}/refundRequests`),
          (s) => {
            setRefunds(flattenRequests(s));
          },
          () => {
            setRefunds([]);
          },
        )
      : noCleanup;
    const stopWithdrawals = isAdmin
      ? onValue(
          ref(db(), `${SHOP_ROOT}/withdrawalRequests`),
          (s) => {
            setWithdrawals(flattenRequests(s));
          },
          () => {
            setWithdrawals([]);
          },
        )
      : noCleanup;
    const stopAffiliateWithdrawals = isAdmin
      ? onValue(
          ref(db(), `${SHOP_ROOT}/affiliateWithdrawalRequests`),
          (s) => {
            setAffiliateWithdrawals(flattenRequests(s));
          },
          () => {
            setAffiliateWithdrawals([]);
          },
        )
      : noCleanup;
    return () => {
      stopTickets();
      stopPayments();
      stopStores();
      stopMembers();
      stopReports();
      stopStaff();
      stopRefunds();
      stopWithdrawals();
      stopAffiliateWithdrawals();
    };
  }, [user, role, isAdmin, isModerator]);
  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/staff/${user.uid}/role`),
      (s) => {
        setRole(snapshotValue(s, z.string()) ?? "");
      },
      () => {
        setRole("");
      },
    );
  }, [user]);

  if (!isAdmin && !isModerator) {
    return null;
  }
  async function setStoreStatus(s: StoreRow, status: string) {
    try {
      await update(ref(db(), SHOP_ROOT), {
        [`stores/${s.storeId}/status`]: status,
        [`stores/${s.storeId}/updatedAt`]: Date.now(),
        [`audit/${pushId()}`]: {
          actorUid: ADMIN_UID,
          action: "store_status",
          storeUid: s.storeId,
          status,
          createdAt: Date.now(),
        },
      });
      toast.success(status === "published" ? "Boutique publiée" : "Boutique désactivée");
    } catch {
      toast.error("Modification refusée");
    }
  }
  async function decideRequest(
    kind: "refundRequests" | "withdrawalRequests" | "affiliateWithdrawalRequests",
    r: FinRow,
    status: string,
    reference?: string,
  ) {
    const base = `${kind}/${r.uid}/${r.id}`;
    try {
      const decision = {
        [`${base}/status`]: status,
        [`${base}/decidedAt`]: Date.now(),
        [`audit/${pushId()}`]: {
          actorUid: ADMIN_UID,
          action: `${kind}_${status}`,
          targetUid: r.uid,
          requestId: r.id,
          createdAt: Date.now(),
        },
      };
      await update(
        ref(db(), SHOP_ROOT),
        reference === undefined || reference === ""
          ? decision
          : { ...decision, [`${base}/reference`]: reference },
      );
      toast.success("Décision enregistrée");
    } catch {
      toast.error("Décision refusée");
    }
  }
  async function answer(t: AdminTicket) {
    try {
      await update(ref(db(), `${SHOP_ROOT}/support/${t.uid}/${t.id}`), {
        reply: reply[t.id]?.trim() ?? "",
        status: "answered",
        repliedAt: Date.now(),
      });
      toast.success("Réponse envoyée");
    } catch {
      toast.error("Réponse non enregistrée");
    }
  }
  async function deleteMember(uid: string, name: string): Promise<void> {
    if (uid === user?.uid) {
      toast.error("Le compte administrateur connecté ne peut pas être supprimé.");
      return;
    }
    if (
      !window.confirm(
        `Supprimer définitivement ${name} ? Cette action efface Authentication et toutes ses données Realtime.`,
      )
    ) {
      return;
    }
    const result = await orderAction({ action: "delete_user", uid });
    if (result.ok) {
      toast.success(result.message);
    } else {
      toast.error(result.message);
    }
  }
  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-bold">
        <ShieldCheck />
        Gestion MS CHOP · Centre Fondateur
      </h1>
      <Tabs
        defaultValue={isAdmin ? adminTabFromUrl() : "reports"}
        onValueChange={(tab) => {
          // Each management area keeps its own address, so the Founder Center can link straight to it.
          const params = new URLSearchParams(window.location.search);
          if (params.get("embedded") === "founder") {
            params.set("onglet", tab);
            window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}`);
          }
        }}
      >
        <TabsList className="w-full justify-start overflow-x-auto">
          {isAdmin && <TabsTrigger value="stores">Boutiques</TabsTrigger>}
          <TabsTrigger value="reports">Signalements</TabsTrigger>
          {isAdmin && <TabsTrigger value="products">Catalogue</TabsTrigger>}
          {isAdmin && <TabsTrigger value="claims">Réclamations</TabsTrigger>}
          {isAdmin && <TabsTrigger value="payments">Paiements</TabsTrigger>}
          {isAdmin && <TabsTrigger value="support">Assistance</TabsTrigger>}
          {isAdmin && <TabsTrigger value="finance">Finances</TabsTrigger>}
          {isAdmin && <TabsTrigger value="team">Équipe</TabsTrigger>}
          {isAdmin && <TabsTrigger value="members">Utilisateurs</TabsTrigger>}
        </TabsList>
        {isAdmin && (
          <TabsContent value="claims" className="space-y-3 pt-3">
            <ClaimsAdmin />
          </TabsContent>
        )}
        {isAdmin && (
          <TabsContent value="finance" className="space-y-6 pt-3">
            <section className="space-y-2">
              <h2 className="font-semibold">Demandes de remboursement</h2>
              {refunds.length > 0 ? (
                refunds.map((r) => (
                  <article
                    key={`${r.uid}-${r.id}`}
                    className="space-y-2 rounded-lg border border-border bg-card p-4"
                  >
                    <p className="font-semibold">
                      {fcfa(r.amount)} · {FIN_STATUS.get(r.status) ?? r.status}
                    </p>
                    <p className="break-all text-xs text-muted-foreground">
                      Commande {r.orderId} · acheteur {r.uid}
                    </p>
                    {r.reason !== undefined && r.reason !== "" && (
                      <p className="text-sm">{r.reason}</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {r.status === "pending" && (
                        <>
                          <Button
                            size="sm"
                            onClick={() => {
                              void decideRequest("refundRequests", r, "approved");
                            }}
                          >
                            Approuver
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              void decideRequest("refundRequests", r, "rejected");
                            }}
                          >
                            Refuser
                          </Button>
                        </>
                      )}
                      {r.status === "approved" && (
                        <Button
                          size="sm"
                          onClick={() => {
                            void decideRequest(
                              "refundRequests",
                              r,
                              "paid",
                              window.prompt("Référence du remboursement (facultatif)") ?? "",
                            );
                          }}
                        >
                          Marquer remboursé
                        </Button>
                      )}
                    </div>
                  </article>
                ))
              ) : (
                <Empty
                  title="Aucune demande"
                  text="Les demandes de remboursement apparaîtront ici."
                />
              )}
            </section>
            <section className="space-y-2">
              <h2 className="font-semibold">Demandes de retrait vendeur</h2>
              {withdrawals.length > 0 ? (
                withdrawals.map((r) => (
                  <article
                    key={`${r.uid}-${r.id}`}
                    className="space-y-2 rounded-lg border border-border bg-card p-4"
                  >
                    <p className="font-semibold">
                      {fcfa(r.amount)} · {FIN_STATUS.get(r.status) ?? r.status}
                    </p>
                    <p className="break-all text-xs text-muted-foreground">
                      Vendeur {r.uid}{r.destinationProvider ? ` · ${r.destinationProvider}` : " · Moyen non précisé"}{r.destinationPhone ? ` · ${r.destinationPhone}` : " · bénéficiaire absent"}
                      {r.reference !== undefined && r.reference !== "" ? ` · réf. ${r.reference}` : ""}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {r.status === "pending" && (
                        <>
                          <Button
                            size="sm"
                            onClick={() => {
                              void decideRequest("withdrawalRequests", r, "approved");
                            }}
                          >
                            Approuver
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              void decideRequest("withdrawalRequests", r, "rejected");
                            }}
                          >
                            Refuser
                          </Button>
                        </>
                      )}
                      {r.status === "approved" && (
                        <Button
                          size="sm"
                          onClick={() => {
                            const reference =
                              window.prompt("Référence du versement (obligatoire)")?.trim() ?? "";
                            if (reference === "") {
                              toast.error("Une référence de versement est obligatoire.");
                              return;
                            }
                            void decideRequest("withdrawalRequests", r, "paid", reference);
                          }}
                        >
                          Marquer versé
                        </Button>
                      )}
                    </div>
                  </article>
                ))
              ) : (
                <Empty title="Aucune demande" text="Les demandes de retrait apparaîtront ici." />
              )}
            </section>
            <section className="space-y-2">
              <h2 className="font-semibold">Demandes de retrait affilié</h2>
              {affiliateWithdrawals.length > 0 ? (
                affiliateWithdrawals.map((r) => (
                  <article key={`${r.uid}-${r.id}`} className="space-y-2 rounded-lg border border-border bg-card p-4">
                    <p className="font-semibold">{fcfa(r.amount)} · {FIN_STATUS.get(r.status) ?? r.status}</p>
                    <p className="break-all text-xs text-muted-foreground">Affilié {r.uid} · {r.destinationProvider ?? "Moyen non précisé"} · {r.destinationPhone ?? "Numéro absent"}</p>
                    {r.reference !== undefined && r.reference !== "" && <p className="text-xs text-muted-foreground">Référence : {r.reference}</p>}
                    <div className="flex flex-wrap gap-2">
                      {r.status === "pending" && <>
                        <Button size="sm" onClick={() => { void decideRequest("affiliateWithdrawalRequests", r, "approved"); }}>Approuver</Button>
                        <Button size="sm" variant="outline" onClick={() => { void decideRequest("affiliateWithdrawalRequests", r, "rejected"); }}>Refuser</Button>
                      </>}
                      {r.status === "approved" && <Button size="sm" onClick={() => {
                        const reference = window.prompt("Référence du versement affilié (obligatoire)")?.trim() ?? "";
                        if (reference === "") { toast.error("Une référence de versement est obligatoire."); return; }
                        void decideRequest("affiliateWithdrawalRequests", r, "paid", reference);
                      }}>Marquer versé</Button>}
                    </div>
                  </article>
                ))
              ) : (
                <Empty title="Aucune demande affiliée" text="Les demandes de retrait des affiliés apparaîtront ici." />
              )}
            </section>
          </TabsContent>
        )}
        {isAdmin && (
          <TabsContent value="team" className="space-y-4 pt-3">
            {staff.length > 0 ? (
              <div className="space-y-2">
                {staff.map((m) => (
                  <div
                    key={m.uid}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3"
                  >
                    <span className="min-w-0 break-all text-sm">
                      {m.uid} · {m.role === "moderator" ? "Modérateur" : "Support"}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void setStaffRole(m.uid, "");
                      }}
                    >
                      Retirer
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="Aucun membre" text="Ajoutez un modérateur ou un membre du support." />
            )}
            <div className="max-w-xl space-y-2 border-t border-border pt-4">
              <Label htmlFor="staff-uid">Identifiant du compte (UID)</Label>
              <Input
                id="staff-uid"
                value={newStaffUid}
                onChange={(e) => {
                  setNewStaffUid(e.target.value.trim());
                }}
              />
              <select
                aria-label="Rôle"
                className="h-10 w-full rounded-lg border border-input bg-card px-3"
                value={newStaffRole}
                onChange={(e) => {
                  setNewStaffRole(e.target.value);
                }}
              >
                <option value="moderator">Modérateur (signalements)</option>
                <option value="support">Support (assistance)</option>
              </select>
              <Button
                disabled={!newStaffUid}
                onClick={() => {
                  void setStaffRole(newStaffUid, newStaffRole);
                  setNewStaffUid("");
                }}
              >
                Ajouter au personnel
              </Button>
            </div>
          </TabsContent>
        )}
        {isAdmin && (
          <TabsContent value="members" className="space-y-3 pt-3">
            <MembersPanel
              members={members}
              stores={stores}
              selfUid={user?.uid}
              selfEmail={user?.email ?? undefined}
              selfName={user?.displayName ?? undefined}
              badges={badges}
              query={memberQuery}
              onQuery={setMemberQuery}
              onPick={(uid, name) => {
                setBadgePassword("");
                setBadgeTarget({ uid, name });
              }}
              onDelete={(uid, name) => {
                void deleteMember(uid, name);
              }}
            />
          </TabsContent>
        )}
        <TabsContent value="reports" className="space-y-3 pt-3">
          {reports.length > 0 ? (
            reports.map((r) => (
              <article key={r.id} className="space-y-2 rounded-lg border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold">{r.reason}</p>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {r.status === "open" ? "À traiter" : "Traité"}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {r.type === "product" ? "Produit" : "Boutique"} ·{" "}
                  {new Date(r.createdAt).toLocaleString("fr-FR")} ·{" "}
                  {textOr(r.reporterEmail, "Compte inconnu")}
                </p>
                {r.details !== undefined && r.details !== "" && (
                  <p className="whitespace-pre-line text-sm">{r.details}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" asChild>
                    <a
                      href={
                        r.type === "product"
                          ? `${window.location.pathname}?produit=${encodeURIComponent(r.targetId)}`
                          : `${window.location.pathname}?boutique=${encodeURIComponent(r.targetUid)}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Voir
                    </a>
                  </Button>
                  {isAdmin && r.type === "product" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void moderate(r.targetId, true);
                      }}
                    >
                      Masquer le produit
                    </Button>
                  )}
                  {isAdmin && r.type === "store" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void setStoreStatus(
                          { storeId: r.targetId || r.targetUid, ownerUid: r.targetUid, status: "" },
                          "paused",
                        );
                      }}
                    >
                      Désactiver la boutique
                    </Button>
                  )}
                  {r.status === "open" && (
                    <Button
                      size="sm"
                      onClick={() => {
                        void resolveReport(r);
                      }}
                    >
                      Marquer traité
                    </Button>
                  )}
                </div>
              </article>
            ))
          ) : (
            <Empty
              title="Aucun signalement"
              text="Les signalements des visiteurs apparaîtront ici."
            />
          )}
        </TabsContent>
        <TabsContent value="stores" className="space-y-3 pt-3">
          {stores.length > 0 ? (
            stores.map((s) => (
              <article
                key={s.storeId}
                className="space-y-2 rounded-lg border border-border bg-card p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 truncate font-semibold">
                    {textOr(s.name, "Sans nom")}
                    {hasVerifiedBadge(badges[s.ownerUid]) && " · vérifiée"}
                  </p>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {STORE_STATUS.get(s.status) ?? s.status}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground break-all">
                  Créateur :{" "}
                  {textOr(
                    s.sellerName,
                    textOr(members.find((m) => m.uid === s.ownerUid)?.name, s.ownerUid),
                  )}{" "}
                  · {textOr(s.contactEmail, "e-mail non renseigné")} · WhatsApp{" "}
                  {textOr(s.whatsapp, "—")} · Tél. {textOr(s.phone, "—")}
                </p>
                <p className="text-sm text-muted-foreground">
                  {textOr(s.location, "Lieu non renseigné")} ·{" "}
                  {textOr(s.hours, "Horaires non renseignés")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" asChild>
                    <a
                      href={`${window.location.pathname}?boutique=${encodeURIComponent(s.storeId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Voir la boutique
                    </a>
                  </Button>
                  {s.status !== "published" && (
                    <Button
                      size="sm"
                      onClick={() => {
                        void setStoreStatus(s, "published");
                      }}
                    >
                      Publier
                    </Button>
                  )}
                  {s.status === "published" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void setStoreStatus(s, "paused");
                      }}
                    >
                      Désactiver
                    </Button>
                  )}
                </div>
              </article>
            ))
          ) : (
            <Empty title="Aucune boutique" text="Les boutiques créées apparaîtront ici." />
          )}
        </TabsContent>
        <TabsContent value="products" className="space-y-3 pt-3">
          {products.map((p) => (
            <article
              key={p.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-4"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold">{p.title}</p>
                <p className="text-sm text-muted-foreground">
                  {p.storeName} · {fcfa(p.price)}
                </p>
                {p.syncErrors !== undefined && p.syncErrors !== "" && (
                  <p className="text-xs text-destructive">Synchronisation : {p.syncErrors}</p>
                )}
              </div>
              <Button
                variant="outline"
                onClick={() => {
                  void moderate(p.id, p.moderationStatus !== "blocked");
                }}
              >
                {p.moderationStatus === "blocked" ? "Autoriser" : "Suspendre"}
              </Button>
            </article>
          ))}
        </TabsContent>
        <TabsContent value="payments" className="space-y-3 pt-3">
          {payments.length > 0 ? (
            payments.map((p) => (
              <article key={p.id} className="rounded-lg border border-border bg-card p-4">
                <p className="font-semibold">
                  {fcfa(p.amount)} · {providerLabel(p.provider)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {purposeLabel(p.purpose)} · {paymentStatusLabel(p.status)} · Réf {p.id.slice(-8)}
                </p>
              </article>
            ))
          ) : (
            <Empty
              title="Aucune transaction"
              text="Les confirmations provenant des fournisseurs apparaîtront ici."
            />
          )}
        </TabsContent>
        <TabsContent value="support" className="space-y-3 pt-3">
          {tickets.map((t) => (
            <article
              key={`${t.uid}-${t.id}`}
              className="space-y-3 rounded-lg border border-border bg-card p-4"
            >
              <p className="font-semibold">{t.subject}</p>
              <p className="text-sm">{t.message}</p>
              <Textarea
                aria-label={`Réponse à ${t.subject}`}
                maxLength={2000}
                value={reply[t.id] ?? t.reply ?? ""}
                onChange={(e) => {
                  setReply((r) => ({ ...r, [t.id]: e.target.value }));
                }}
              />
              <Button
                disabled={(reply[t.id]?.trim() ?? "") === ""}
                onClick={() => {
                  void answer(t);
                }}
              >
                Répondre
              </Button>
            </article>
          ))}
        </TabsContent>
      </Tabs>
      <Dialog
        open={!!badgeTarget}
        onOpenChange={(o) => {
          if (!o) {
            setBadgeTarget(null);
          }
        }}
      >
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BadgeCheck className="h-5 w-5 text-primary" /> Badge bleu
            </DialogTitle>
            <DialogDescription>
              {badgeTarget && hasVerifiedBadge(badges[badgeTarget.uid])
                ? `Retirer le badge bleu de ${badgeTarget.name} ?`
                : `Activer le badge bleu pour ${badgeTarget?.name ?? ""} pendant un an ?`}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              void (async (): Promise<void> => {
                e.preventDefault();
                if (!badgeTarget) {
                  return;
                }
                setBadgeBusy(true);
                const ok = await changeBadge(badgeTarget.uid, badgePassword);
                setBadgeBusy(false);
                if (ok) {
                  setBadgeTarget(null);
                }
              })();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="badge-password">Votre mot de passe de connexion</Label>
              <Input
                id="badge-password"
                type="password"
                autoComplete="current-password"
                autoFocus
                value={badgePassword}
                onChange={(e) => {
                  setBadgePassword(e.target.value);
                }}
              />
            </div>
            <DialogFooter>
              <Button
                type="submit"
                disabled={badgeBusy || !badgePassword.trim()}
                className="w-full rounded-full"
              >
                {badgeTarget && hasVerifiedBadge(badges[badgeTarget.uid])
                  ? "Retirer le badge"
                  : "Activer le badge"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
function pushId() {
  return `${Date.now()}-${crypto.randomUUID()}`;
}

function MembersPanel({
  members,
  stores,
  selfUid,
  selfEmail,
  selfName,
  badges,
  query,
  onQuery,
  onPick,
  onDelete,
}: {
  members: Array<MemberRow>;
  stores: Array<StoreRow>;
  selfUid?: string | undefined;
  selfEmail?: string | undefined;
  selfName?: string | undefined;
  badges: Record<string, Parameters<typeof hasVerifiedBadge>[0]>;
  query: string;
  onQuery: (q: string) => void;
  onPick: (uid: string, name: string) => void;
  onDelete: (uid: string, name: string) => void;
}) {
  const byUid = new Map<string, MemberRow>();
  for (const m of members) {
    byUid.set(m.uid, m);
  }
  for (const s of stores) {
    if (s.ownerUid && !byUid.has(s.ownerUid)) {
      byUid.set(s.ownerUid, {
        uid: s.ownerUid,
        name: textOr(s.sellerName, textOr(s.name, "")),
        email: s.contactEmail,
      });
    }
  }
  if (selfUid !== undefined && selfUid !== "" && !byUid.has(selfUid)) {
    byUid.set(selfUid, { uid: selfUid, name: selfName, email: selfEmail });
  }
  const q = query.trim().toLowerCase();
  const rows = [...byUid.values()].flatMap((m) => {
    const shops = stores.filter((s) => s.ownerUid === m.uid);
    const matches =
      q === "" ||
      [m.name, m.email, m.uid, ...shops.map((s) => s.name)].some((v) =>
        (v ?? "").toLowerCase().includes(q),
      );
    return matches ? [Object.assign({}, m, { shops })] : [];
  });
  const withShop = rows.filter((m) => m.shops.length).length;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-border bg-card p-3 text-center">
          <p className="font-display text-2xl font-extrabold text-primary">{byUid.size}</p>
          <p className="text-xs text-muted-foreground">Utilisateurs inscrits</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-3 text-center">
          <p className="font-display text-2xl font-extrabold text-primary">{withShop}</p>
          <p className="text-xs text-muted-foreground">Avec une boutique</p>
        </div>
      </div>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => {
            onQuery(e.target.value);
          }}
          placeholder="Rechercher un nom, e-mail ou boutique"
          className="rounded-full pl-9"
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Touchez un nom pour activer ou retirer le badge bleu. La corbeille supprime Authentication
        et toutes les données liées.
      </p>
      {rows.length > 0 ? (
        rows.map((m) => {
          const name = textOr(m.name, textOr(m.email, "Membre sans nom"));
          const verified = hasVerifiedBadge(badges[m.uid]);
          return (
            <div
              key={m.uid}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left"
            >
              <button
                type="button"
                onClick={() => {
                  onPick(m.uid, name);
                }}
                className="min-w-0 text-left transition hover:text-primary"
              >
                <p className="flex items-center gap-1 font-semibold">
                  <span className="truncate">{name}</span>
                  {verified && <BadgeCheck className="h-4 w-4 shrink-0 text-primary" />}
                  {m.uid === selfUid && (
                    <span className="shrink-0 rounded-full bg-secondary px-2 text-[10px]">
                      Vous
                    </span>
                  )}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {textOr(m.email, "E-mail non renseigné")}
                </p>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Store className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {m.shops.length > 0
                      ? m.shops.map((s) => textOr(s.name, "Boutique")).join(", ")
                      : "Pas de boutique"}
                  </span>
                </p>
              </button>
              <div className="flex flex-col items-end gap-2">
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${verified ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}
                >
                  {verified ? "Badge actif" : "Sans badge"}
                </span>
                {m.uid !== selfUid && (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    title="Supprimer le compte et ses données"
                    aria-label={`Supprimer ${name}`}
                    onClick={() => {
                      onDelete(m.uid, name);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          );
        })
      ) : (
        <Empty title="Aucun utilisateur" text="Aucun compte ne correspond à la recherche." />
      )}
    </div>
  );
}
