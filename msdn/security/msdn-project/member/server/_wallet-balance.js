// Portefeuille MSDN : les récompenses de tâches restent comptabilisées à part,
// mais font partie du montant retirable. Toutes les mutations se font dans une
// transaction sur le profil complet pour éviter les courses entre deux demandes.
const amountOf = value => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const nonNegative = value => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export function walletTotals(profile = {}) {
  const balance = nonNegative(profile?.balance);
  const taskBalance = nonNegative(profile?.taskBalance);
  const reserved = nonNegative(profile?.withdrawalReserved);
  const locked = nonNegative(profile?.lockedBalance); // solde bloqué par le fondateur : compté dans le total, jamais retirable
  const total = balance + taskBalance;
  return { balance, taskBalance, reserved, locked, total, free: Math.max(0, total - reserved - locked) };
}

export function reserveWalletWithdrawal(profile, amount) {
  const value = amountOf(amount);
  if (!value || !profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  const totals = walletTotals(profile);
  if (totals.free < value) return null;
  return { ...profile, withdrawalReserved: totals.reserved + value };
}

export function debitWalletWithdrawal(profile, amount, { requireReservation = true } = {}) {
  const value = amountOf(amount);
  if (!value || !profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  const totals = walletTotals(profile);
  if (totals.total < value || (requireReservation && totals.reserved < value)) return null;
  const fromBalance = Math.min(totals.balance, value);
  const fromTaskBalance = value - fromBalance;
  return {
    profile: {
      ...profile,
      balance: totals.balance - fromBalance,
      taskBalance: totals.taskBalance - fromTaskBalance,
      withdrawalReserved: requireReservation ? Math.max(0, totals.reserved - value) : totals.reserved,
    },
    fromBalance,
    fromTaskBalance,
    amount: value,
  };
}

export function restoreWalletWithdrawal(profile, amount, split = {}, { restoreReservation = true } = {}) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  const value = amountOf(amount);
  const fromBalance = nonNegative(split.fromBalance);
  const fromTaskBalance = nonNegative(split.fromTaskBalance);
  if (!value || fromBalance + fromTaskBalance !== value) return null;
  const totals = walletTotals(profile);
  return {
    ...profile,
    balance: totals.balance + fromBalance,
    taskBalance: totals.taskBalance + fromTaskBalance,
    withdrawalReserved: restoreReservation ? totals.reserved + value : totals.reserved,
  };
}

export function releaseWalletReservation(profile, amount) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  const value = amountOf(amount);
  if (!value) return { ...profile };
  const totals = walletTotals(profile);
  return { ...profile, withdrawalReserved: Math.max(0, totals.reserved - value) };
}

// Nouveau workflow MSDN : le montant est débité dès la soumission de la demande.
// Le détail du débit est conservé dans le profil pour permettre un remboursement
// idempotent en cas de refus/annulation, sans réutiliser une réservation ancienne.
export function debitWalletWithdrawalAtSubmit(profile, amount, withdrawalId, createdAt = Date.now()) {
  const value = amountOf(amount);
  const id = String(withdrawalId || "").trim();
  if (!value || !id || !profile || typeof profile !== "object" || Array.isArray(profile)) return null;
  const totals = walletTotals(profile);
  if (totals.free < value) return null;
  const ledger = profile.withdrawalDebitLedger && typeof profile.withdrawalDebitLedger === "object" && !Array.isArray(profile.withdrawalDebitLedger)
    ? profile.withdrawalDebitLedger : {};
  if (ledger[id]) return null;
  const fromBalance = Math.min(totals.balance, value);
  const fromTaskBalance = value - fromBalance;
  return {
    profile: {
      ...profile,
      balance: totals.balance - fromBalance,
      taskBalance: totals.taskBalance - fromTaskBalance,
      withdrawalDebitLedger: {
        ...ledger,
        [id]: { amount: value, fromBalance, fromTaskBalance, status: "debited", createdAt: Number(createdAt) || Date.now() },
      },
    },
    fromBalance,
    fromTaskBalance,
    amount: value,
  };
}

// Remboursement idempotent : une demande ne peut restaurer son débit qu'une fois.
export function refundWalletWithdrawalAtSubmit(profile, withdrawalId, refundedAt = Date.now()) {
  const id = String(withdrawalId || "").trim();
  if (!id || !profile || typeof profile !== "object" || Array.isArray(profile)) return null;
  const ledger = profile.withdrawalDebitLedger && typeof profile.withdrawalDebitLedger === "object" && !Array.isArray(profile.withdrawalDebitLedger)
    ? profile.withdrawalDebitLedger : {};
  const debit = ledger[id];
  if (!debit || debit.status !== "debited") return null;
  const amount = amountOf(debit.amount);
  const fromBalance = nonNegative(debit.fromBalance);
  const fromTaskBalance = nonNegative(debit.fromTaskBalance);
  if (!amount || fromBalance + fromTaskBalance !== amount) return null;
  const totals = walletTotals(profile);
  return {
    ...profile,
    balance: totals.balance + fromBalance,
    taskBalance: totals.taskBalance + fromTaskBalance,
    withdrawalDebitLedger: {
      ...ledger,
      [id]: { ...debit, status: "refunded", refundedAt: Number(refundedAt) || Date.now() },
    },
  };
}

// Compatibilité : libérer une ancienne réservation une seule fois lors d'un refus/annulation.
export function releaseWalletWithdrawalReservation(profile, withdrawalId, amount) {
  const id = String(withdrawalId || "").trim();
  const value = amountOf(amount);
  if (!id || !value || !profile || typeof profile !== "object" || Array.isArray(profile)) return null;
  const ledger = profile.withdrawalReleaseLedger && typeof profile.withdrawalReleaseLedger === "object" && !Array.isArray(profile.withdrawalReleaseLedger)
    ? profile.withdrawalReleaseLedger : {};
  if (ledger[id]) return null;
  const totals = walletTotals(profile);
  // Une ancienne demande marquée reserved doit encore avoir ce montant réservé.
  // Ne jamais laisser un refus "réussir" en libérant un montant absent.
  if (totals.reserved < value) return null;
  const released = releaseWalletReservation(profile, value);
  if (!released) return null;
  return {
    ...released,
    withdrawalReleaseLedger: { ...ledger, [id]: { amount: value, status: "released", releasedAt: Date.now() } },
  };
}
