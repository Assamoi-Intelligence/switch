# ADR 0001 : la limite d'exposition est appliquée par Blnk

## Contexte
La limite d'exposition par cycle ne doit jamais être dépassée, y compris sous des requêtes
simultanées. Le switch ne doit tenir aucun solde en parallèle de Blnk.

## Décision
Chaque paiement est une transaction Blnk synchrone (`skip_queue: true`) entre les balances
`@<participant>_c<cycle>`, avec `allow_overdraft: false` et `overdraft_limit` égal à la limite
d'exposition, lue dans la métadonnée `exposure_limit` de l'identity Blnk du participant.
Blnk verrouille les balances source et destination (verrou Redis), relit les soldes sous ce
verrou, applique ou refuse. `lock_wait_timeout` est porté à 10 s.

## Conséquences
- La vérification est atomique : pas de « check-then-act » côté switch.
- Entorse assumée à la Clean Architecture : la règle de limite s'exécute dans l'infrastructure
  et non dans le domaine. Le domaine conserve les règles qui ne dépendent pas des soldes.
- Le débit est limité par la sérialisation sur la paire de balances la plus sollicitée.
- Une modification de limite est prise en compte en 30 s (cache du switch).
- Un verrou non obtenu entraîne un refus `LEDGER_BUSY`, sans effet dans le ledger.

## Alternatives écartées
- Lecture de la position puis écriture : non atomique, dépassement possible sous concurrence.
- Verrou applicatif (`SELECT ... FOR UPDATE` sur une table de positions) : impose un solde
  parallèle dans la base du switch, contraire au sujet.