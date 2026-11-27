# Statuts d'un paiement

```mermaid
stateDiagram-v2
  [*] --> PENDING : demande reçue et enregistrée
  PENDING --> ACCEPTED : écriture Blnk appliquée
  PENDING --> REJECTED : limite dépassée (EXPOSURE_LIMIT_EXCEEDED), ledger occupé (LEDGER_BUSY), ledger sans réponse après réconciliation (LEDGER_UNAVAILABLE)
  ACCEPTED --> CANCELLING : annulation par l'émetteur, cycle encore OPEN
  CANCELLING --> CANCELLED : écriture inverse appliquée
  CANCELLING --> ACCEPTED : écriture inverse refusée (limite du destinataire) ou jamais appliquée
  ACCEPTED --> SETTLED : clôture du cycle
  REJECTED --> [*]
  CANCELLED --> [*]
  SETTLED --> [*]
```

- Un paiement resté PENDING plus de 60 s est réconcilié par sa référence auprès de Blnk.
- Une annulation restée CANCELLING plus de 60 s est réconciliée par la référence de son écriture inverse (`CXL-<id>`).
- La clôture d'un cycle attend que ses paiements PENDING et CANCELLING soient résolus.
- L'annulation est une transaction inverse soumise à la limite d'exposition du destinataire,
  et non un remboursement Blnk (qui ignore les limites).