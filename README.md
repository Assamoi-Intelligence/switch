# Switch de règlement multi-participants

Switch de paiement entre participants (fintechs, opérateurs Mobile Money, banques) :
chaque paiement est accepté ou refusé en temps réel, chaque participant a une limite
d'exposition par cycle, et les positions sont réglées en net deux fois par jour.

Stack : **NestJS (TypeScript)**, **PostgreSQL**, **Blnk** (ledger), **Keycloak** (identité),
Redis (requis par Blnk).

---

## Démarrage

Prérequis : Docker Desktop (8 Go de RAM alloués conseillés), Node.js 22 et npm pour les tests et scripts (`npm install`).

```bash
docker compose up -d --build
```

Au premier démarrage : migrations de la base `switch`, import du realm Keycloak `switch`,
création des identities Blnk des participants. Compter environ une minute avant que Keycloak réponde.

| Service | URL | Usage |
|---|---|---|
| Switch (API) | http://localhost:3000 | API ; contrat OpenAPI sur http://localhost:3000/docs |
| Keycloak | http://localhost:8080 | Console : `admin` / `admin`, realm `switch` |
| Blnk | http://localhost:5001 | API du ledger (lecture des positions) |
| PostgreSQL | localhost:5432 | Bases `switch`, `blnk`, `keycloak` (`postgres` / `postgres`) |

### Identifiants de démonstration (fictifs)

| Type | Identifiant | Secret / mot de passe | Droits |
|---|---|---|---|
| Participant | `participant-wave` | `wave-dev-secret` | envoyer, annuler, consulter |
| Participant | `participant-orange` | `orange-dev-secret` | envoyer, annuler, consulter |
| Participant | `participant-ecobank` | `ecobank-dev-secret` | envoyer, consulter |
| Opérateur | `alice.ops` | `alice` | `ops-viewer` |
| Opérateur | `bob.settlement` | `bob` | `ops-viewer`, `settlement-operator` |
| Opérateur | `carla.audit` | `carla` | `auditor` |

Limites d'exposition initiales (provisionnées dans Blnk) : Wave 50 000, Orange 1 000 000, Ecobank 500 000 XOF.

### Premier paiement

```bash
TOKEN=$(curl -s -X POST http://localhost:8080/realms/switch/protocol/openid-connect/token \
  -d grant_type=client_credentials -d client_id=participant-wave -d client_secret=wave-dev-secret | jq -r .access_token)

curl -s -X POST http://localhost:3000/payments \
  -H "Authorization: Bearer $TOKEN" -H "Idempotency-Key: demo-00000001" -H "Content-Type: application/json" \
  -d '{"receiverId":"orange","amount":5000,"currency":"XOF"}'
```

### Clôture manuelle d'un cycle

```bash
OP=$(curl -s -X POST http://localhost:8080/realms/switch/protocol/openid-connect/token \
  -d grant_type=password -d client_id=backoffice -d username=bob.settlement -d password=bob | jq -r .access_token)

curl -s -X POST http://localhost:3000/ops/cycles/close -H "Authorization: Bearer $OP"
```

Commandes PowerShell équivalentes : `docs/tests-manuels-auth.md`.

---

## API

| Méthode | Route | Droit requis | Rôle |
|---|---|---|---|
| POST | `/payments` | `payments:send` | Créer un paiement (en-tête `Idempotency-Key` obligatoire) |
| GET | `/payments/:reference` | `payments:read` | Consulter un paiement (émetteur ou destinataire) |
| POST | `/payments/:reference/cancel` | `payments:cancel` | Annuler un paiement (émetteur, cycle ouvert) |
| POST | `/ops/cycles/close` | rôle `settlement-operator` | Clôturer le cycle ouvert |
| GET | `/ops/cycles/:id/settlement` | rôle `ops-viewer` | Fichier de règlement d'un cycle |
| GET | `/ops/audit-log` | rôle `auditor` | Journal d'audit |
| GET | `/auth/me` | jeton valide | Identité résolue (diagnostic) |
| GET | `/health` | aucun | Santé du service |

Contrat complet : `docs/openapi.json` (généré depuis `/docs-json`).

### Codes de réponse de `POST /payments`

| Situation | Code |
|---|---|
| Paiement accepté | `201`, `status: ACCEPTED` |
| Paiement refusé (limite, ledger occupé) | `201`, `status: REJECTED` + `rejectionReason` |
| Issue du ledger inconnue | `202`, `status: PENDING` (réconcilié automatiquement) |
| Rejeu d'une requête identique | `200` + en-tête `Idempotent-Replayed: true` |
| Même clé, requête différente | `409 IDEMPOTENCY_KEY_REUSED` |
| Règle métier violée | `422` |
| Jeton absent, invalide ou révoqué | `401` |
| Droit insuffisant | `403` |

---

## Architecture

Clean Architecture organisée par fonctionnalité. Diagramme : `docs/diagramme-architecture.md`.
Analyse de montée en charge, USDC et risques : `docs/architecture.md`.

```
src/
├── payments/          création, consultation, annulation, réconciliation des paiements
│   ├── domain/        règles pures (validation, propriété, statuts) — aucun import externe
│   ├── application/   cas d'usage et ports (interfaces)
│   ├── infrastructure/adaptateurs Postgres et Blnk
│   └── interface/     contrôleur HTTP, tâche planifiée de réconciliation
├── cycles/            clôture et fichier de règlement (même découpage)
└── shared/            authentification (guard, audit), base de données, client Blnk
```

**Règles de dépendance**, vérifiées par ESLint (`npx eslint "src/**/*.ts"`, règles `no-restricted-imports`
dans `eslint.config.mjs`) :
- `domain` n'importe ni framework, ni base de données, ni autre couche ;
- `application` n'importe ni framework ni `infrastructure`/`interface` ;
- une fonctionnalité n'accède à une autre que par ses ports publics : `cycles` déclare le port
  `CyclePayments`, que `payments` implémente. Aucune fonctionnalité ne lit les tables d'une autre.

Vérification : ajouter `import { Injectable } from '@nestjs/common';` dans `src/payments/domain/payment.ts`
fait échouer ESLint (« Le domaine ne dépend d'aucun framework ni stockage »).

Les cas d'usage n'ont aucun décorateur NestJS ; ils sont instanciés par les modules (`useFactory`).
Le même cas d'usage `CloseCycle` est appelé par le contrôleur HTTP et par la tâche planifiée.

---

## Choix techniques

| Choix | Justification |
|---|---|
| **NestJS** | Modules = frontières par fonctionnalité ; injection de dépendances adaptée aux ports et adaptateurs ; validation, planification et OpenAPI intégrés. Go aurait offert de meilleures performances brutes, mais le besoin (20 paiements/s) ne l'exige pas et je maîtrise mieux TypeScript. |
| **SQL sans ORM** (`pg`) | Les garanties reposent sur des verrous précis (`FOR SHARE`, verrous consultatifs, `ON CONFLICT`) qu'un ORM masque. |
| **Blnk** | Positions, limites et écritures. Voir la section suivante. |
| **Keycloak** | Client credentials pour les participants, authorization code + PKCE pour les opérateurs. Voir `docs/securite.md`. |
| **Redis** | Requis par Blnk (file de transactions, verrous distribués des balances). Le switch ne l'utilise pas directement. |
| **Pas de file de messages** | À 20 paiements/s, l'outbox Postgres suffit et évite un composant de plus. Un broker devient justifié à 500 paiements/s (voir `docs/architecture.md`). |
| **Clôtures à 00h00 et 12h00** (Africa/Abidjan) | Le sujet impose deux règlements par jour sans fixer les heures. Configurable via `CYCLE_CLOSE_CRON` et `CYCLE_TIMEZONE`. |

### Ce qui est dans Blnk, ce qui est dans la base du switch

| Blnk | Base `switch` |
|---|---|
| Une identity par participant, avec la limite d'exposition (`meta_data.exposure_limit`) | Participants (lien vers le client Keycloak et l'identity Blnk) |
| Une balance par participant et par cycle (`@wave_c3`), créée par indicateur | Cycles (`OPEN`, `CLOSING`, `CLOSED`) |
| Chaque paiement accepté = une transaction synchrone (`skip_queue`) avec `overdraft_limit` | Paiements : statut, idempotence, empreinte de la requête, références Blnk |
| Chaque annulation = une transaction inverse soumise à la limite du destinataire | Outbox des notifications |
| Lecture des soldes à la clôture | Fichiers de règlement (photo figée + SHA-256), journal d'audit |

Le switch ne tient aucun solde : les positions ne sont lues que dans Blnk. Le fichier de règlement
est une photo figée, jamais mise à jour.

### Fonctions de Blnk utilisées

- **Identities** (`POST/GET /identities`) : support de la limite d'exposition, modifiable sans redéploiement.
- **Indicateurs de balance** (`@participant_cN`) : une balance par cycle, créée au premier usage.
- **Transactions synchrones** (`skip_queue: true`) : Blnk verrouille les balances source et destination,
  relit les soldes, vérifie `overdraft_limit` et écrit de façon atomique. C'est ce qui garantit la limite
  sous concurrence (ADR 0001).
- **Référence unique** : protège contre une double écriture lors d'une reprise.
- **Recherche par référence** (`GET /transactions/reference/:ref`) : réconciliation des paiements en suspens.
- **Lecture de balance par indicateur** : construction du fichier de règlement.

Non utilisé volontairement : le remboursement Blnk (`/refund-transaction`), qui force un découvert illimité
et permettrait de dépasser la limite du destinataire.

---

## Garanties et mécanismes

| Exigence | Mécanisme | Référence |
|---|---|---|
| Seuls les participants autorisés | JWT Keycloak vérifié (signature, `iss`, `aud`, `exp`) + introspection | `src/shared/auth` |
| Pas de rejeu | `UNIQUE (sender_id, idempotency_key)` + référence unique dans Blnk | Étape paiement |
| Pas de falsification | Empreinte SHA-256 de la requête ; émetteur issu du jeton ; champs inconnus refusés | `CreatePayment` |
| Limite jamais dépassée | Vérification atomique par Blnk sous verrou des balances | ADR 0001 |
| Annulation avant clôture | Transition `ACCEPTED → CANCELLING` sous verrou du cycle ouvert | `CancelPayment` |
| Clôture sans interruption | Bascule atomique du cycle ; attente des paiements en cours ; double contrôle | ADR 0002 |
| Ensemble juste | Positions Blnk = positions recalculées depuis les paiements ; somme nulle | `buildSettlement` |
| Aucun paiement perdu sur panne | Statut `PENDING` écrit avant l'appel au ledger ; réconciliation par référence | `ReconcilePendingPayments` |
| Participant désactivé bloqué sans redémarrage | Introspection, cache de 5 s | `docs/securite.md` |
| Accès au paiement d'un autre : refus | Règles de propriété du domaine ; `403` tracé dans `audit_log` | `assertCanView`, `assertIsSender` |
| Opérateur sans le bon rôle : refus tracé | Guard global + `audit_log` | `AuthGuard` |

---

## Ce qui a été réellement testé

Tout ce qui suit a été exécuté le 27/11/2026 sur un poste de développement (Intel Core i7-1165G7, 16 Go,
Windows + Docker Desktop), après `docker compose down -v` puis `docker compose up -d --build`.

**Démarrage depuis un état vierge** : les trois participants sont provisionnés dans Blnk
(`Participant ... provisioned in Blnk`). Le switch redémarre une fois si Blnk n'est pas encore prêt ;
Keycloak répond après ≈ 100 s.

**Tests unitaires** (`npm test`, sans Docker) : 4 suites, 17 tests au vert.
- `CreatePayment` : acceptation, refus pour limite, rejeu, conflit de clé, issue inconnue, paiement vers soi-même, absence de cycle ouvert ;
- `CancelPayment` : annulation, non-émetteur, rejeu, paiement réglé, cycle fermé, limite du destinataire ;
- `buildSettlement` : règlement équilibré, divergence ledger/paiements, somme non nulle.

**Tests de charge et de cohérence** (stack Docker démarrée) :
- `node test/load/close-under-load.mjs` : clôture du cycle 1 pendant un flux continu (Orange et Ecobank → Wave).
  Résultat : 180 paiements envoyés, 180 acceptés, 0 échec ; clôture HTTP 201 ; somme de contrôle nulle ;
  fichier = Blnk pour les trois participants (Ecobank −3 400, Orange −3 600, Wave +7 000) ;
  chaque paiement compté dans un seul cycle (69 dans le cycle 1, 111 dans le cycle 2).
- `node test/load/limit-race.mjs 2` : 200 paiements simultanés de 1 000 XOF de Wave (limite 50 000, position de départ +11 100).
  Résultat : 61 acceptés (attendu : 61), 139 refusés `EXPOSURE_LIMIT_EXCEEDED`, aucun en suspens ;
  position finale −49 900, jamais sous −50 000 ; Blnk a débité exactement les paiements acceptés.

**Scénario API** (script exécuté contre la stack) :
création `201 ACCEPTED` ; rejeu `200` + `Idempotent-Replayed` ; même clé avec un autre montant `409 IDEMPOTENCY_KEY_REUSED` ;
consultation par le destinataire `200`, par un tiers `403 NOT_PAYMENT_PARTY` ; annulation par un tiers `403 NOT_PAYMENT_PARTY`,
par Ecobank sans le droit `payments:cancel` `403` ; annulation par l'émetteur `200 CANCELLED`, puis rejeu `200` + `Idempotent-Replayed`.
Les trois refus sont tracés dans `audit_log` (`not_payment_party`, `missing payments:cancel`).

**Tests manuels** : authentification, autorisation, audit et révocation (`docs/tests-manuels-auth.md`).

**Non testé** : arrêt brutal pendant un flux de paiements, charge à 40 participants ou 500 paiements/s.

Mesures et méthode de reproduction : `docs/performance.md`.

---

## Limites connues

- **Environnement de démonstration** : secrets en clair dans `docker-compose.yml` (valeurs fictives),
  Keycloak sans TLS (`sslRequired: none`), direct access grant activé pour les opérateurs, API Blnk sans clé.
- **Instance unique** : caches d'introspection (5 s) et de limites (30 s) en mémoire ; à partager via Redis en multi-instance.
- **Paiement sans réponse du ledger** : après 60 s, s'il est introuvable dans Blnk, il est rejeté (`LEDGER_UNAVAILABLE`)
  plutôt que rejoué, pour ne jamais écrire dans un cycle en clôture.
- **Une seule devise** (XOF, sans subdivision) ; montants limités à 2^53 − 1 unités.
- **Débit** borné par la sérialisation de Blnk sur une même paire de balances (20 à 30 paiements/s mesurés).
- **Consultation par les opérateurs** non exposée (seuls les participants concernés lisent un paiement).

---

## Ce qui manque, et comment je le ferais

### Notifications aux participants (partiel)
Fait : les événements `cycle.settled` sont écrits dans l'outbox, dans la même transaction que la clôture.
À faire :
- écrire `payment.accepted`, `payment.rejected` et `payment.cancelled` (émetteur et destinataire) dans l'outbox,
  dans la même transaction que le changement de statut ;
- un worker lit les événements avec `SELECT ... FOR UPDATE SKIP LOCKED`, appelle le webhook du participant
  (corps signé HMAC, identifiant d'événement pour la déduplication côté participant) et réessaie avec un délai
  croissant (`attempts`, `next_attempt_at`) jusqu'à l'accusé de réception ;
- livraison au moins une fois : un arrêt brutal laisse l'événement `PENDING`, renvoyé au redémarrage ;
- un simulateur de partenaires (`partner-sim`) pour recevoir les webhooks et provoquer des échecs.

### Feature flags
- Table `feature_flags (key, environment, participant_id NULL, enabled)`, lue via un port `FeatureFlags`
  avec un cache de 5 s : activation sans déploiement, par environnement et par participant ;
- flags prévus : type de paiement, activation d'un nouveau participant, règlement en USDC ;
- vérification dans les cas d'usage (refus `FEATURE_DISABLED`), administration réservée à un rôle opérateur et tracée ;
- alternative outillée : Unleash, si le nombre de flags et de règles de ciblage augmente.

### Logs structurés
- `nestjs-pino` : logs JSON sur la sortie standard, un identifiant de requête et la référence du paiement
  sur chaque ligne, propagés à Blnk (`meta_data`) pour suivre un paiement de bout en bout ;
- masquage des en-têtes `Authorization`, des jetons et des secrets ;
- collecte par Promtail vers Loki, consultation dans Grafana (filtre par référence) ;
- rétention : 30 jours pour les logs techniques ; au moins 5 ans pour les traces de transactions et l'audit
  (recommandation GAFI sur la conservation des données), à valider avec la conformité.

### Tests automatisés de bout en bout
Les 9 vérifications de l'entretien en tests Jest contre la stack Docker (ou Testcontainers), dont l'arrêt brutal
(`docker kill` pendant un flux de paiements) ; mesures de charge reproductibles avec k6.

---

## Avec deux semaines de plus

1. Notifications complètes (outbox, worker, signature, simulateur) et test d'arrêt brutal automatisé.
2. Feature flags et logs structurés avec Loki/Grafana.
3. Suite e2e des 9 vérifications dans la CI, et campagne k6 à 40 participants.
4. Montée en charge : sous-balances par participant pour les comptes très sollicités, caches partagés,
   plusieurs instances du switch et de Blnk (voir `docs/architecture.md`).
5. Sécurité : TLS partout, mTLS ou `private_key_jwt` pour les participants, secrets dans un coffre,
   clé d'API Blnk, droits SQL en ajout seul sur `audit_log`.
6. Réconciliation continue Blnk/switch (et non seulement à la clôture), avec alertes.
7. Back-office : consultation des paiements par les opérateurs, modification des limites tracée.

---

## Documentation

| Document | Contenu |
|---|---|
| `docs/architecture.md` | Montée en charge (40 participants, 500 paiements/s), USDC, risques |
| `docs/diagramme-architecture.md` | Diagramme d'architecture |
| `docs/data.md` | Schéma de données |
| `docs/statuts.md` | Diagramme des statuts d'un paiement |
| `docs/sequence-paiement.md` | Séquence d'un paiement avec cas d'échec |
| `docs/cycles.md` | Cycles et règlement |
| `docs/securite.md` | Authentification, autorisation, révocation |
| `docs/performance.md` | Mesures et reproduction |
| `docs/adr/0001-limite-exposition-dans-blnk.md` | Limite appliquée par Blnk (entorse assumée) |
| `docs/adr/0002-cloture-de-cycle.md` | Clôture sans interruption des paiements |
| `docs/openapi.json` | Contrat d'API |
| `docs/tests-manuels-auth.md` | Scénarios manuels d'authentification |
