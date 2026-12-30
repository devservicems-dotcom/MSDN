import assert from 'node:assert/strict';
import {
  walletTotals,
  debitWalletWithdrawalAtSubmit,
  refundWalletWithdrawalAtSubmit,
  releaseWalletWithdrawalReservation,
  reserveWalletWithdrawal,
} from '../server/_wallet-balance.js';

// Débit principal puis tâches ; le remboursement doit respecter exactement cette répartition.
const original = { balance: 10000, taskBalance: 5000, withdrawalReserved: 2000 };
const submitted = debitWalletWithdrawalAtSubmit(original, 6000, 'withdrawal_001', 1000);
assert.ok(submitted);
assert.equal(submitted.fromBalance, 6000);
assert.equal(submitted.fromTaskBalance, 0);
assert.equal(submitted.profile.balance, 4000);
assert.equal(submitted.profile.taskBalance, 5000);
assert.equal(walletTotals(submitted.profile).free, 7000);
assert.equal(submitted.profile.withdrawalDebitLedger.withdrawal_001.status, 'debited');

const refunded = refundWalletWithdrawalAtSubmit(submitted.profile, 'withdrawal_001', 2000);
assert.ok(refunded);
assert.equal(refunded.balance, original.balance);
assert.equal(refunded.taskBalance, original.taskBalance);
assert.equal(refunded.withdrawalDebitLedger.withdrawal_001.status, 'refunded');
assert.equal(refundWalletWithdrawalAtSubmit(refunded, 'withdrawal_001'), null, 'Un même retrait ne doit jamais être remboursé deux fois.');

// Vérifie le débit partagé entre le solde principal et les récompenses de tâches.
const split = debitWalletWithdrawalAtSubmit({ balance: 2000, taskBalance: 9000 }, 5000, 'withdrawal_002', 3000);
assert.ok(split);
assert.equal(split.fromBalance, 2000);
assert.equal(split.fromTaskBalance, 3000);
const splitRefund = refundWalletWithdrawalAtSubmit(split.profile, 'withdrawal_002', 4000);
assert.equal(splitRefund.balance, 2000);
assert.equal(splitRefund.taskBalance, 9000);

// Les montants bloqués et réservés ne doivent pas être retirables.
assert.equal(debitWalletWithdrawalAtSubmit({ balance: 10000, lockedBalance: 4000 }, 7000, 'withdrawal_003'), null);
assert.equal(debitWalletWithdrawalAtSubmit({ balance: 10000, withdrawalReserved: 4000 }, 7000, 'withdrawal_004'), null);

// Compatibilité avec les demandes historiques qui avaient réservé les fonds.
const legacyReserved = reserveWalletWithdrawal({ balance: 8000 }, 3000);
assert.ok(legacyReserved);
const released = releaseWalletWithdrawalReservation(legacyReserved, 'legacy_001', 3000);
assert.ok(released);
assert.equal(released.withdrawalReserved, 0);
assert.equal(releaseWalletWithdrawalReservation(released, 'legacy_001', 3000), null, 'Une ancienne réservation ne doit être libérée qu’une fois.');
assert.equal(releaseWalletWithdrawalReservation({ balance: 8000 }, 'legacy_002', 3000), null, 'Ne pas marquer libérée une réservation inexistante.');

console.log('MSDN portefeuille : débit immédiat, remboursement idempotent, partage principal/tâches et compatibilité legacy : OK');
