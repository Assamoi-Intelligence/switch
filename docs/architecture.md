# Architecture : montée en charge, règlement en USDC et risques

## 1. Situation actuelle

3 participants, 20 paiements/s. Une instance du switch (NestJS), une instance de Blnk (serveur + worker),
un PostgreSQL partagé par le switch, Blnk et Keycloak, un Redis utilisé par Blnk.
Chaque paiement est une transaction Blnk synchrone : Blnk verrouille les balances source et destination,
vérifie la limite d'exposition et écrit. Mesure sur poste de développement : ≈ 40 ms par transaction
lorsque les paiements portent sur la même paire de balances, soit 20 à 30 paiements/s par balance (`docs/performance.md`).

## 2. Ce qui casse en premier à 40 participants et 500 paiements/s

Par ordre d'apparition attendu :

1. **Les balances très sollicitées dans Blnk.** Le verrou porte sur la source *et* la destination.
   Les flux ne sont pas uniformes : un grand opérateur Mobile Money peut recevoir 30 % des paiements
   (150 paiements/s) sur une seule balance. Toutes ces transactions se sérialisent, alors que la mesure
   donne 20 à 30 paiements/s par balance. Les délais d'attente du verrou explosent, puis les refus `LEDGER_BUSY`.
2. **La clôture.** 500 paiements/s pendant 12 h donnent ≈ 21,6 millions de paiements par cycle.
   Le passage en `SETTLED` (un `UPDATE` de millions de lignes) et le recalcul des positions par agrégation
   deviennent longs et lourds (verrous, journal de transactions).
3. **PostgreSQL partagé.** Switch, Blnk et Keycloak se disputent les connexions et les entrées/sorties
   (≈ 4 requêtes switch et plusieurs écritures Blnk par paiement).
4. **Les notifications.** 500 paiements/s produisent ≈ 1 000 webhooks/s ; un participant lent ou indisponible
   ne doit pas retarder les autres.
5. **Le fonctionnement mono-instance.** Caches en mémoire (introspection, limites) et tâches planifiées
   supposent une seule instance du switch.
6. **Keycloak**, appelé pour l'introspection (une fois par jeton et par tranche de 5 s), devient un point
   de défaillance unique du chemin de paiement.

## 3. Ce que je change

- **Sous-balances pour les participants très sollicités.** Les positions d'un participant sont réparties
  sur K balances par cycle (`@orange_c12_s0` … `s7`), choisies par hachage de la référence du paiement.
  Le verrou porte sur une sous-balance, ce qui multiplie le débit par K. La limite est répartie entre
  sous-balances, avec un rééquilibrage périodique ; la clôture somme les sous-balances.
  Alternative à évaluer par mesure : le mode en file de Blnk avec contrôles des montants en attente
  et coalescence des transactions sur les balances chaudes.
- **Clôture sans mise à jour de masse.** Le statut « réglé » est déduit du statut du cycle (`CLOSED`)
  au lieu d'être écrit sur chaque paiement. Table `payments` partitionnée par cycle ; le contrôle des positions
  agrège une seule partition, en parallèle de la lecture des soldes Blnk.
- **Bases séparées.** Une instance PostgreSQL par service (switch, Blnk, Keycloak), PgBouncer devant chacune,
  réplicas en lecture pour le back-office et les rapports.
- **Notifications découplées.** Worker d'outbox déployé séparément, files par participant, et un broker
  (NATS JetStream ou Kafka) lorsque le débit d'événements dépasse ce que l'outbox Postgres absorbe.
  C'est à ce stade qu'une file de messages devient justifiée.
- **Switch sans état, plusieurs instances.** Caches d'introspection et de limites dans Redis ; réconciliation
  avec `FOR UPDATE SKIP LOCKED` ; la clôture est déjà protégée par un verrou consultatif PostgreSQL.
- **Keycloak en cluster** et vérification locale des JWT conservée ; durée du cache d'introspection
  ajustable selon le délai de révocation acceptable.
- **Observabilité.** Latence p95/p99 par étape, taux de `LEDGER_BUSY`, contention par balance, profondeur
  de l'outbox ; traces OpenTelemetry (supportées par Blnk) corrélées par référence de paiement.

## 4. Ajouter un règlement en USDC

Principe : les positions restent calculées en XOF dans Blnk ; seule la **jambe de règlement** change
pour les participants qui l'ont choisie.

- **Activation** par feature flag, par participant (`settlement.usdc`), sans déploiement.
- **Fichier de règlement** : chaque ligne indique le rail (`BANK` ou `USDC`). Pour une ligne USDC,
  le montant est converti au taux figé à la clôture (source, horodatage, marge). Ces données entrent
  dans l'empreinte SHA-256 du fichier.
- **Ledger** : balances de règlement en USDC dans Blnk (`@wave_settlement_usdc`), avec une précision
  de 1 000 000 (6 décimales). Chaque instruction de règlement est une transaction Blnk *inflight*,
  validée à la confirmation on-chain, annulée en cas d'échec.
- **Nouveau port `SettlementRail`** dans la fonctionnalité `cycles`, avec deux adaptateurs :
  `BankRail` (virement simulé aujourd'hui) et `UsdcRail` (API d'un dépositaire régulé).
  Le cas d'usage de clôture ne change pas.
- **Exécution** : adresses de portefeuille des participants enregistrées et vérifiées à l'avance ;
  identifiant d'instruction idempotent ; attente d'un nombre de confirmations défini ; rapprochement
  entre le hash de la transaction on-chain et la transaction Blnk.
- **Trésorerie** : le switch doit disposer d'un préfinancement en USDC et en XOF, puisqu'un participant
  peut payer en XOF pendant qu'un autre est réglé en USDC. Le risque de change doit être porté explicitement
  (par le switch ou par le participant).

## 5. Risques majeurs

### Techniques
- **Blnk est un composant critique et jeune** : tests de charge avant mise en production, sauvegardes,
  et plan de sortie (le ledger est isolé derrière des ports : changer de ledger revient à réécrire deux adaptateurs).
- **Redis est un point de défaillance unique de Blnk** (verrous) : sans Redis, aucun paiement n'est accepté.
  Redis en haute disponibilité nécessaire.
- **Divergence entre Blnk et le switch** : détectée seulement à la clôture aujourd'hui. Réconciliation continue à ajouter.
- **Notifications non implémentées** : un participant ne peut pas encore s'appuyer sur les webhooks.
- **Rejet des paiements sans réponse du ledger après 60 s** : correct pour l'intégrité des cycles, mais
  le participant doit être notifié, sinon il peut croire son paiement en cours.

### Réglementaires
- **Agrément** : l'exploitation d'un système de paiement dans l'UEMOA est soumise à l'autorisation et à la
  surveillance de la BCEAO ; les exigences (continuité, audit, sécurité) s'imposent à l'architecture.
- **Risque de crédit entre participants** : les limites d'exposition ne sont pas garanties. Un participant
  en défaut au moment du règlement laisse les autres créanciers. Il faut un préfinancement, des garanties
  ou un fonds de garantie, et une procédure de défaut.
- **LBC/FT** : aucun filtrage des paiements ni déclaration de soupçon n'est en place. En production :
  filtrage des listes de sanctions, détection d'anomalies, conservation des données de transaction
  (au moins 5 ans selon le GAFI), coordination avec la cellule de renseignement financier (CENTIF).
- **Données personnelles** : les références et métadonnées ne doivent pas contenir de données des clients
  finaux sans base légale ; en Côte d'Ivoire, la loi n° 2013-450 et l'ARTCI encadrent ces traitements.
- **USDC** : le cadre applicable aux crypto-actifs dans l'UEMOA n'est pas stabilisé, et un règlement
  en actif libellé en dollars relève aussi de la réglementation des changes. Une validation juridique
  et l'accord du régulateur sont des préalables, ainsi que l'application de la « travel rule » du GAFI
  (recommandation 16) aux transferts d'actifs virtuels.
