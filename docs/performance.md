# Mesures de performance

## Environnement
- Machine : Intel Core i7-1165G7 (4 cœurs, 2,8 GHz), 16 Go de RAM, Windows 10 + Docker Desktop (WSL 2)
- Stack : `docker compose up` (Postgres 16, Redis 7.2, Blnk 0.15.7, Keycloak 26.4, switch NestJS), démarrée depuis un état vierge
- Date des mesures : 27/11/2026

## Test de concurrence sur la limite d'exposition
Commande : `node test/load/limit-race.mjs 2`

200 paiements de 1 000 XOF envoyés simultanément par un même participant (Wave → Orange),
position de départ +11 100 (paiements reçus pendant le test de clôture), limite 50 000.

| Mesure | Résultat |
|---|---|
| Paiements acceptés | 61 (attendu : 61) |
| Paiements refusés (limite) | 139 |
| Paiements en suspens | 0 |
| Position finale | −49 900 (jamais sous −50 000) |
| Durée totale | 8,2 s |
| Débit sur une même paire de balances | ≈ 24 paiements/s (≈ 41 ms par transaction) |

## Clôture sous charge
Commande : `node test/load/close-under-load.mjs`

Flux continu pendant 6 s (lots de 10 paiements de 100 XOF, Orange et Ecobank → Wave), clôture déclenchée à 2 s.

| Mesure | Résultat |
|---|---|
| Paiements envoyés / acceptés / en échec | 180 / 180 / 0 |
| Répartition | 69 dans le cycle clôturé, 111 dans le nouveau cycle |
| Fichier de règlement | HTTP 201, somme de contrôle nulle, égal aux soldes Blnk pour les 3 participants |
| Débit | ≈ 30 paiements/s, tous vers la même balance destinataire (Wave) |

## Analyse
Blnk sérialise les transactions sur une même paire de balances (verrou Redis sur la source
et la destination). C'est ce qui garantit la limite, et c'est aussi la borne du débit :
entre 20 et 30 paiements/s lorsqu'une balance est commune à tous les paiements, sur cette machine.
Le besoin actuel (20 paiements/s, toutes paires confondues) est couvert. À 500 paiements/s,
cette sérialisation est le premier goulot d'étranglement (voir le document d'architecture).
