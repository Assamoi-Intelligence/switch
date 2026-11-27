import { randomUUID } from 'node:crypto';

const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8080/realms/switch';
const SWITCH = process.env.SWITCH_URL ?? 'http://localhost:3000';
const BLNK = process.env.BLNK_URL ?? 'http://localhost:5001';

const PARTICIPANTS = ['ecobank', 'orange', 'wave'];
const SENDERS = ['orange', 'ecobank'];
const RECEIVER = 'wave';
const SECRETS = { orange: 'orange-dev-secret', ecobank: 'ecobank-dev-secret' };
const AMOUNT = 100;
const DURATION_MS = 6_000;
const CLOSE_AFTER_MS = 2_000;
const BATCH = 10;

async function token(form) {
  const res = await fetch(`${KEYCLOAK}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
  if (!res.ok) throw new Error(`Token request failed: ${res.status}`);
  return (await res.json()).access_token;
}

async function position(participant, cycleId) {
  const indicator = encodeURIComponent(`@${participant}_c${cycleId}`);
  const res = await fetch(`${BLNK}/balances/indicator/${indicator}/currency/XOF`);
  if (res.status === 404) return 0;
  if (!res.ok) throw new Error(`Balance lookup failed: ${res.status}`);
  return Number((await res.json()).balance);
}

const tokens = {};
for (const s of SENDERS) {
  tokens[s] = await token({ grant_type: 'client_credentials', client_id: `participant-${s}`, client_secret: SECRETS[s] });
}
const bob = await token({ grant_type: 'password', client_id: 'backoffice', username: 'bob.settlement', password: 'bob' });

const runId = randomUUID().slice(0, 8);
let seq = 0;
async function pay(sender) {
  const res = await fetch(`${SWITCH}/payments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokens[sender]}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `close-${runId}-${seq++}`,
    },
    body: JSON.stringify({ receiverId: RECEIVER, amount: AMOUNT, currency: 'XOF' }),
  });
  return { sender, http: res.status, body: await res.json().catch(() => null) };
}

const warmup = await pay('orange');
if (warmup.body?.status !== 'ACCEPTED') throw new Error(`Warm-up payment failed: ${JSON.stringify(warmup)}`);
const cycleA = warmup.body.cycleId;
const before = {};
for (const s of SENDERS) before[s] = await position(s, cycleA);

const results = [];
let closeResult;
const startedAt = Date.now();
const closing = new Promise((r) => setTimeout(r, CLOSE_AFTER_MS)).then(async () => {
  const res = await fetch(`${SWITCH}/ops/cycles/close`, { method: 'POST', headers: { Authorization: `Bearer ${bob}` } });
  closeResult = { http: res.status, body: await res.json().catch(() => null) };
});
while (Date.now() - startedAt < DURATION_MS) {
  const batch = Array.from({ length: BATCH }, (_, i) => pay(SENDERS[i % SENDERS.length]));
  results.push(...(await Promise.all(batch)));
}
await closing;

const accepted = results.filter((r) => r.http === 201 && r.body?.status === 'ACCEPTED');
const failed = results.filter((r) => !(r.http === 201 && r.body?.status === 'ACCEPTED'));
const cycleB = Math.max(...accepted.map((r) => r.body.cycleId));
const file = closeResult?.body;

console.log(`Cycle clôturé : ${cycleA}, nouveau cycle : ${cycleB}`);
console.log(`Paiements envoyés : ${results.length}, acceptés : ${accepted.length}, en échec : ${failed.length}`);
console.log(`Clôture : HTTP ${closeResult?.http}, checksum ${file?.checksum}`);

const checks = [
  ['La clôture a réussi', closeResult?.http === 201 && file?.cycleId === cycleA],
  ['Aucun paiement en échec pendant la clôture', failed.length === 0],
  ['Des paiements ont été acceptés dans les deux cycles', cycleB > cycleA],
  ['La somme de contrôle du fichier est nulle', file?.controlSum === 0],
];

for (const p of PARTICIPANTS) {
  const line = file?.lines?.find((l) => l.participantId === p);
  const ledger = await position(p, cycleA);
  checks.push([`Fichier = Blnk pour ${p} (${line?.netPosition} / ${ledger})`, line?.netPosition === ledger]);
}

for (const s of SENDERS) {
  const inA = accepted.filter((r) => r.sender === s && r.body.cycleId === cycleA).length;
  const inB = accepted.filter((r) => r.sender === s && r.body.cycleId === cycleB).length;
  const debitedA = before[s] - (await position(s, cycleA));
  const debitedB = -(await position(s, cycleB));
  checks.push([`${s} : ${inA} paiements comptés dans le cycle ${cycleA}`, debitedA === inA * AMOUNT]);
  checks.push([`${s} : ${inB} paiements comptés dans le cycle ${cycleB}`, debitedB === inB * AMOUNT]);
}

for (const [label, ok] of checks) console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${label}`);
if (failed.length > 0) console.log('Exemples d’échecs :', failed.slice(0, 3));
process.exitCode = checks.every(([, ok]) => ok) ? 0 : 1;