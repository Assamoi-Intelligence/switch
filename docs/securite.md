# Authentification et autorisation

## Flux choisis
- **Participants (machine à machine)** : OAuth2 *client credentials*. Chaque participant
  a son client Keycloak (`participant-wave`…). Pas d'humain, pas de navigateur.
- **Opérateurs du back-office** : *authorization code + PKCE* via le client public `backoffice`.
  Pour la démo sans interface, le *direct access grant* est activé : **à désactiver en production**.
- Le switch ne stocke **aucun** secret de participant. Il possède un seul identifiant,
  `switch-api`, qui sert uniquement à appeler l'introspection.

## Vérification d'un jeton
1. Signature RS256 vérifiée localement via le JWKS (`jose`), avec contrôle de `iss`, `aud=switch-api` et `exp`.
2. Introspection Keycloak, résultat positif mémorisé 5 s par jeton (`jti`).
3. Keycloak injoignable : refus (fail closed, 503).

## Durée de vie et révocation
- Jetons d'accès : 5 min (`accessTokenLifespan: 300`). Pas de refresh token pour les participants.
- Désactiver un client ou un utilisateur dans Keycloak le bloque en **≤ 5 s**, sans redémarrage,
  grâce à l'introspection.
- Compromis : 5 s de délai de révocation contre ~100× moins d'appels à Keycloak.
  À 500 paiements/s avec plusieurs instances, ce cache passerait dans Redis.

## Autorisation
- Participants : rôles client `switch-api` → `payments:send`, `payments:cancel`, `payments:read`.
- Opérateurs : rôles realm → `ops-viewer`, `settlement-operator`, `auditor`.
- Propriété : un participant n'agit que sur ses propres paiements (contrôle dans les cas d'usage).
- Tout refus (403) et toute action d'opérateur sont écrits dans `audit_log`.