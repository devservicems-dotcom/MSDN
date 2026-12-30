import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseRetention, retentionHours, retentionLabel, retentionMs } from "../server/_status-retention.js";

const H = 3600000;
// Par défaut : 24 heures, pour les statuts comme pour le Statut Pro.
assert.equal(retentionMs({}, "status"), 24 * H);
assert.equal(retentionMs(null, "pro"), 24 * H);
// Les deux durées sont indépendantes.
assert.equal(retentionMs({ statusHours: 6, proHours: 168 }, "status"), 6 * H);
assert.equal(retentionMs({ statusHours: 6, proHours: 168 }, "pro"), 168 * H);
// Une valeur hors limites revient à 24 heures.
assert.equal(retentionHours(0), 24);
assert.equal(retentionHours(5000), 24);
assert.equal(retentionHours("abc"), 24);
// Durée personnalisée : de 1 heure à 30 jours.
assert.deepEqual(parseRetention({ statusHours: 1, proHours: 720 }), { ok: true, value: { statusHours: 1, proHours: 720 } });
assert.equal(parseRetention({ statusHours: 0, proHours: 24 }).ok, false);
assert.equal(parseRetention({ statusHours: 24, proHours: 721 }).ok, false);
assert.equal(retentionLabel(1), "1 heure");
assert.equal(retentionLabel(12), "12 heures");
assert.equal(retentionLabel(168), "7 jours");

const publish = await readFile(new URL("../server/status-publish.js", import.meta.url), "utf8");
const cleanup = await readFile(new URL("../server/status-cleanup.js", import.meta.url), "utf8");
const founder = await readFile(new URL("../../founder/server/_status-retention.js", import.meta.url), "utf8");
const member = await readFile(new URL("../server/_status-retention.js", import.meta.url), "utf8");
assert.ok(publish.includes("retentionMs(") && !publish.includes("now+86400000"), "La publication suit la durée choisie");
assert.ok(cleanup.includes("retentionMs(") && cleanup.includes("destroyCloudMedia"), "Le nettoyage suit la durée choisie et efface les médias");
assert.equal(founder, member, "Le même calcul de durée côté Membres et côté Fondateur");
console.log("Durée des statuts réglable (statuts et Statut Pro séparés, 1 h à 30 jours, médias effacés) : OK.");
