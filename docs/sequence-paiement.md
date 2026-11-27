# Séquence de création d'un paiement

```mermaid
sequenceDiagram
  autonumber
  participant P as Participant
  participant K as Keycloak
  participant S as Switch
  participant DB as PostgreSQL (switch)
  participant B as Blnk

  P->>K: POST /token (client credentials)
  K-->>P: access_token (5 min)
  P->>S: POST /payments + Bearer + Idempotency-Key
  S->>K: Introspection (cache 5 s)
  alt Jeton invalide ou révoqué
    S-->>P: 401
  end
  S->>DB: INSERT PENDING (cycle OPEN, FOR SHARE) ON CONFLICT DO NOTHING
  alt Clé déjà utilisée, requête identique
    S-->>P: 200 paiement d'origine (Idempotent-Replayed)
  else Clé déjà utilisée, requête différente
    S-->>P: 409 IDEMPOTENCY_KEY_REUSED
  else Aucun cycle ouvert
    S-->>P: 503 NO_OPEN_CYCLE
  end
  S->>B: GET /identities/:id (limite, cache 30 s)
  S->>B: POST /transactions (skip_queue, overdraft_limit)
  alt Transaction appliquée
    B-->>S: 201 APPLIED
    S->>DB: UPDATE ACCEPTED
    S-->>P: 201 ACCEPTED
  else Limite dépassée
    B-->>S: 400 exceeds overdraft limit
    S->>DB: UPDATE REJECTED (EXPOSURE_LIMIT_EXCEEDED)
    S-->>P: 201 REJECTED
  else Verrou non obtenu
    B-->>S: 423 Locked
    S->>DB: UPDATE REJECTED (LEDGER_BUSY)
    S-->>P: 201 REJECTED
  else Timeout ou erreur réseau
    S-->>P: 202 PENDING (réconcilié par référence)
  end
```