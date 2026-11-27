# Cycles et règlement

Deux clôtures par jour (00h00 et 12h00, Africa/Abidjan), configurables par `CYCLE_CLOSE_CRON`
et `CYCLE_TIMEZONE`, et clôture manuelle via `POST /ops/cycles/close` (rôle `settlement-operator`).

```mermaid
stateDiagram-v2
  [*] --> OPEN : cycle précédent passé en CLOSING (même transaction)
  OPEN --> CLOSING : clôture déclenchée
  CLOSING --> CLOSING : contrôle en échec ou paiements PENDING (reprise à la clôture suivante)
  CLOSING --> CLOSED : fichier de règlement enregistré
  CLOSED --> [*]
```

## Étapes de la clôture
1. Verrou consultatif Postgres : une seule clôture à la fois, toutes instances confondues.
2. Bascule atomique : cycle N en CLOSING, cycle N+1 ouvert.
3. Attente des paiements PENDING du cycle N (2 min max). Les paiements PENDING depuis plus
   de 60 s sont réconciliés par référence auprès de Blnk.
4. Contrôles : position Blnk = position recalculée depuis les paiements, pour chaque participant ;
   somme des positions nulle. En cas d'échec, rien n'est réglé et le cycle reste CLOSING.
5. Paiements ACCEPTED du cycle passés en SETTLED (idempotent).
6. Transaction finale : fichier de règlement (empreinte SHA-256 du JSON canonique),
   cycle CLOSED, événement `cycle.settled` par participant dans l'outbox.

## Fichier de règlement
`GET /ops/cycles/:id/settlement` (rôle `ops-viewer`). Chaque ligne donne la position nette,
l'action (`PAY`, `RECEIVE`, `NONE`) et le montant. Le virement réel entre participants
est hors périmètre (simulé).