# Mesures de performance

## Environnement
- Machine : <ton processeur>, <ta RAM>, Windows + Docker Desktop (WSL 2)
- Stack : `docker compose up` (Postgres 16, Redis 7.2, Blnk 0.15.7, Keycloak 26.4, switch NestJS)

## Test de concurrence sur la limite d'exposition
Commande : `node test/load/limit-race.mjs 1`

200 paiements de 1 000 XOF envoyés simultanément par un même participant (Wave → Orange),
position de départ −5 000, limite 50 000.

| Mesure | Résultat |
|---|---|
| Paiements acceptés | 45 (attendu : 45) |
| Paiements refusés (limite) | 155 |
| Position finale | −50 000 (jamais sous la limite) |
| Durée totale | 10,5 s |
| Débit sur une même paire de balances | ≈ 19 paiements/s (≈ 50 ms par transaction) |

## Analyse
Blnk sérialise les transactions sur une même paire de balances (verrou Redis sur la source
et la destination). C'est ce qui garantit la limite, et c'est aussi la borne du débit :
environ 20 paiements/s pour une même paire, sur cette machine.
Le besoin actuel (20 paiements/s, toutes paires confondues) est couvert. À 500 paiements/s,
cette sérialisation est le premier goulot d'étranglement (voir le document d'architecture).