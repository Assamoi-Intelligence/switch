# Statuts d'un paiement

```mermaid
stateDiagram-v2
  [*] --> PENDING : demande reçue, notée au brouillon
  PENDING --> ACCEPTED : ligne écrite dans Blnk
  PENDING --> REJECTED : plafond dépassé, participant inactif, fonctionnalité désactivée
  ACCEPTED --> CANCELLED : annulation par l'émetteur, cycle encore ouvert
  ACCEPTED --> SETTLED : clôture du cycle
  REJECTED --> [*]
  CANCELLED --> [*]
  SETTLED --> [*]
```

Un paiement resté en `PENDING` après un crash est vérifié au redémarrage :
on demande à Blnk s'il a une transaction avec cette référence
(`GET /transactions/reference/:ref`), puis on corrige le statut.