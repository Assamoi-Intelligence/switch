# ADR 0002 : clôture de cycle sans interruption des paiements

## Contexte
Les paiements continuent d'arriver pendant la clôture. Les positions réglées doivent être exactes
et égales à celles de Blnk, et aucun paiement ne doit être perdu ou compté dans deux cycles.

## Décision
- Une balance Blnk par participant et par cycle (`@<participant>_c<cycle>`) : les soldes d'un cycle
  en clôture ne reçoivent plus d'écriture.
- Bascule OPEN → CLOSING et ouverture du cycle suivant dans une même transaction. L'insertion d'un
  paiement verrouille le cycle (`FOR SHARE`) : la bascule attend les insertions en cours, et aucune
  insertion ne vise ensuite le cycle en clôture. Une insertion qui ne voit aucun cycle ouvert
  pendant la bascule est rejouée (nouvel instantané).
- Attente des paiements PENDING du cycle, réconciliés par référence s'ils sont bloqués.
- Double contrôle avant règlement (Blnk = paiements, somme nulle) ; en cas d'écart, rien n'est réglé.
- Clôture exclusive (verrou consultatif Postgres) et reprenable (cycle resté CLOSING).
- Frontière entre fonctionnalités : `cycles` déclare le port `CyclePayments`, implémenté par
  `payments`. Aucune transaction n'est partagée : le passage en SETTLED est idempotent et précède
  la finalisation.

## Conséquences
- Pas d'indisponibilité pendant la clôture.
- Un paiement resté sans réponse du ledger plus de 60 s est rejeté (LEDGER_UNAVAILABLE),
  jamais rejoué dans un cycle en clôture.
- La clôture dure au moins le temps de résolution des paiements en cours (quelques secondes).

## Alternatives écartées
- Suspendre les paiements pendant la clôture : contraire au besoin.
- Un solde unique par participant avec instantané à l'heure de clôture : nécessite de dater
  précisément chaque écriture et rend le rapprochement fichier/Blnk indirect.