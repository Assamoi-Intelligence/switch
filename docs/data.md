# Modèle de données

- **Blnk** : les positions (un solde par participant et par cycle, ex. `@wave_c1`),
  les limites d'exposition et les écritures.
- **Base `switch`** : tout le reste, sans aucun solde.

```mermaid
erDiagram
  PARTICIPANTS ||--o{ PAYMENTS : envoie
  CYCLES ||--o{ PAYMENTS : contient
  CYCLES ||--o| SETTLEMENT_FILES : produit
  PARTICIPANTS ||--o{ OUTBOX_EVENTS : notifie
  PAYMENTS {
    uuid id PK
    text reference UK
    text sender_id FK
    text receiver_id FK
    bigint amount
    bigint cycle_id FK
    text status
    text idempotency_key
  }
  CYCLES {
    bigint id PK
    text status
  }
  PARTICIPANTS {
    text id PK
    text keycloak_client_id UK
    text webhook_url
  }
  OUTBOX_EVENTS {
    bigint id PK
    text type
    jsonb payload
    text status
  }
  SETTLEMENT_FILES {
    bigint cycle_id PK
    jsonb content
    text checksum
  }
```