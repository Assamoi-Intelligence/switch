# Diagramme d'architecture

```mermaid
flowchart LR
  subgraph Clients
    P["Participants<br/>(Wave, Orange, Ecobank)<br/>client credentials"]
    O["Opérateurs back-office<br/>auth code + PKCE"]
  end

  subgraph Switch["Switch (NestJS)"]
    G["AuthGuard global<br/>JWT + introspection + audit"]
    subgraph PAY["payments"]
      PC["HTTP : /payments"]
      PU["Cas d'usage<br/>Create / Get / Cancel"]
      PR["Réconciliation PENDING<br/>(toutes les 10 s)"]
    end
    subgraph CYC["cycles"]
      CC["HTTP : /ops/cycles"]
      CS["Cron 00h00 / 12h00"]
      CU["Cas d'usage CloseCycle"]
    end
  end

  KC["Keycloak<br/>realm switch"]
  subgraph Ledger["Blnk"]
    BS["blnk-server :5001"]
    BW["blnk-worker"]
  end
  R[("Redis<br/>verrous et file Blnk")]
  subgraph PG["PostgreSQL"]
    DBS[("switch<br/>paiements, cycles,<br/>outbox, règlements, audit")]
    DBB[("blnk<br/>balances, transactions")]
    DBK[("keycloak")]
  end

  P -->|jeton| KC
  O -->|jeton| KC
  P -->|HTTPS + Bearer| G
  O -->|HTTPS + Bearer| G
  G --> PC
  G --> CC
  G -.->|JWKS, introspection| KC
  PC --> PU
  CC --> CU
  CS --> CU
  CU -->|port CyclePayments| PU
  PU -->|transactions synchrones,<br/>identities| BS
  CU -->|lecture des balances| BS
  PR -->|recherche par référence| BS
  PU --> DBS
  CU --> DBS
  G --> DBS
  BS --> DBB
  BW --> DBB
  BS --> R
  BW --> R
  KC --> DBK
```

## Lecture du diagramme

- **Le guard global** authentifie chaque requête (signature JWT via JWKS, introspection mise en cache 5 s),
  construit l'identité (participant ou opérateur), vérifie la permission ou le rôle, et trace les refus.
- **`payments`** possède la table `payments` et parle à Blnk pour écrire les transactions et lire les limites.
- **`cycles`** possède les tables `cycles` et `settlement_files`. Il obtient ce dont il a besoin sur les
  paiements par le port `CyclePayments`, implémenté par `payments`.
- **Blnk** porte les positions (une balance par participant et par cycle), les limites (identities)
  et les écritures. Redis lui sert de file et de verrou distribué.
- **Une instance PostgreSQL, trois bases** : chaque service possède ses données et n'accède pas à celles des autres.
