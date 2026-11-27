// Vérifie que la limite d'exposition n'est jamais dépassée sous des requêtes simultanées.
// Usage : node test/load/limit-race.mjs [cycleId] [émetteur] [destinataire]
import { randomUUID } from 'node:crypto';

const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8080/realms/switch';
const SWITCH = process.env.SWITCH_URL ?? 'http://localhost:3000';
const BLNK = process.env.BLNK_URL ?? 'http://localhost:5001';

const cycleId = process.argv[2] ?? '1';
const sender = process.argv[3] ?? 'wave';
const receiver = process.argv[4] ?? 'orange';
const CONCURRENCY = 200;
const AMOUNT = 1_000;
const SECRETS = { wave: 'wave-dev-secret', orange: 'orange-dev-secret', ecobank: 'ecobank-dev-secret' };

async function getToken(participant) {
  const res = await fetch(`${KEYCLOAK}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: `participant-${participant}`,
      client_secret: SECRETS[participant],
    }),
  });
  if (!res.ok) throw new Error(`Token request failed: ${res.status}`);
  return (await res.json()).access_token;
}

async function getPosition(participant) {
  const indicator = encodeURIComponent(`@${participant}_c${cycleId}`);
  const res = await fetch(`${BLNK}/balances/indicator/${indicator}/currency/XOF`);
  if (res.status === 404) return 0;
  if (!res.ok) throw new Error(`Balance lookup failed: ${res.status} ${await res.text()}`);
  return Number((await res.json()).balance);
}

async function getExposureLimit(participant) {
  const res = await fetch(`${BLNK}/identities`);
  if (!res.ok) throw new Error(`Identity lookup failed: ${res.status}`);
  const identity = (await res.json()).find((i) => i.meta_data?.participant_id === participant);
  if (!identity) throw new Error(`No Blnk identity for participant ${participant}`);
  return Number(identity.meta_data.exposure_limit);
}

const token = await getToken(sender);
const limit = await getExposureLimit(sender);
const before = await getPosition(sender);
const runId = randomUUID().slice(0, 8);

const startedAt = Date.now();
const responses = await Promise.all(
  Array.from({ length: CONCURRENCY }, (_, i) =>
    fetch(`${SWITCH}/payments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `race-${runId}-${i}`,
      },
      body: JSON.stringify({ receiverId: receiver, amount: AMOUNT, currency: 'XOF' }),
    }).then(async (r) => ({ http: r.status, body: await r.json().catch(() => null) })),
  ),
);
const elapsedMs = Date.now() - startedAt;
const after = await getPosition(sender);

const tally = {};
for (const r of responses) {
  const key = [r.http, r.body?.status, r.body?.rejectionReason ?? r.body?.code].filter(Boolean).join(' ');
  tally[key] = (tally[key] ?? 0) + 1;
}
const accepted = responses.filter((r) => r.body?.status === 'ACCEPTED').length;
const busy = responses.filter((r) => r.body?.rejectionReason === 'LEDGER_BUSY').length;
const pending = responses.filter((r) => r.body?.status === 'PENDING').length;
const expected = Math.min(CONCURRENCY, Math.max(0, Math.floor((before + limit) / AMOUNT)));

console.log(`Émetteur ${sender}, cycle ${cycleId}, limite ${limit}`);
console.log(`Position avant : ${before}, après : ${after}`);
console.log(`${CONCURRENCY} requêtes en ${elapsedMs} ms`);
console.table(tally);

const checks = [
  ['La position ne passe jamais sous -limite', after >= -limit],
  ['Blnk a débité exactement les paiements acceptés', before - after === accepted * AMOUNT],
  ['Aucun paiement en suspens', pending === 0],
  [
    `Acceptations : ${accepted}, attendu : ${expected}`,
    busy > 0 ? accepted <= expected : accepted === expected,
  ],
];
for (const [label, ok] of checks) console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${label}`);
process.exitCode = checks.every(([, ok]) => ok) ? 0 : 1;