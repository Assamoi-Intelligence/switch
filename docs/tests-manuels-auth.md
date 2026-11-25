# Tests manuels : authentification et autorisation

Scénarios rejouables à la main pour vérifier l'intégration Keycloak du switch
(authentification des participants et des opérateurs, autorisation fine, audit, révocation).

Les commandes sont écrites pour **PowerShell** (Windows PowerShell 5.1 ou PowerShell 7).
Elles doivent être exécutées **dans une même session**, car les jetons sont conservés
dans des variables d'un test à l'autre.

## Prérequis

- La stack est démarrée : `docker compose up -d --build`
- Keycloak a importé le realm `switch` (console : http://localhost:8080, `admin` / `admin`)
- Le switch répond sur http://localhost:3000

## Identifiants de démonstration

Valeurs fictives, définies dans `infra/keycloak/switch-realm.json`.

| Type | Identifiant | Secret / mot de passe | Droits |
|---|---|---|---|
| Participant | `participant-wave` | `wave-dev-secret` | `payments:send`, `payments:cancel`, `payments:read` |
| Participant | `participant-orange` | `orange-dev-secret` | `payments:send`, `payments:cancel`, `payments:read` |
| Participant | `participant-ecobank` | `ecobank-dev-secret` | `payments:send`, `payments:read` |
| Opérateur | `alice.ops` | `alice` | `ops-viewer` |
| Opérateur | `bob.settlement` | `bob` | `ops-viewer`, `settlement-operator` |
| Opérateur | `carla.audit` | `carla` | `auditor` |

## Fonctions utilitaires

À coller une fois au début de la session.

```powershell
$KeycloakToken = 'http://localhost:8080/realms/switch/protocol/openid-connect/token'
$Switch = 'http://localhost:3000'

# Obtient un jeton d'accès auprès de Keycloak
function Get-Token($body) {
  (Invoke-RestMethod -Method Post -Uri $KeycloakToken -Body $body).access_token
}

# Appelle une route du switch et affiche le code HTTP et le corps de la réponse,
# y compris pour les erreurs 4xx/5xx.
function Invoke-Switch($path, $token) {
  $headers = @{}
  if ($token) { $headers.Authorization = "Bearer $token" }
  try {
    $r = Invoke-WebRequest -Uri "$Switch$path" -Headers $headers -UseBasicParsing
    "$($r.StatusCode) $($r.Content)"
  } catch {
    "$([int]$_.Exception.Response.StatusCode) $($_.ErrorDetails.Message)"
  }
}
```

---

## Test 0 : route publique sans jeton

```powershell
Invoke-Switch '/health'
```

**Attendu :** `200 {"status":"ok"}`

**Vérifie :** les routes marquées `@Public()` sont accessibles malgré le guard global.

---

## Test 1 : authentification d'un participant

```powershell
$wave = Get-Token @{ grant_type='client_credentials'; client_id='participant-wave'; client_secret='wave-dev-secret' }
Invoke-Switch '/auth/me' $wave
```

**Attendu :**

```
200 {"kind":"participant","participantId":"wave","clientId":"participant-wave","permissions":["payments:send","payments:cancel","payments:read"]}
```

L'ordre des permissions peut varier.

**Vérifie :** signature, `iss`, `aud` et introspection valides ; `azp` résolu en participant métier ;
permissions lues depuis `resource_access["switch-api"].roles`.

---

## Test 2 : droits différents selon le participant

```powershell
$ecobank = Get-Token @{ grant_type='client_credentials'; client_id='participant-ecobank'; client_secret='ecobank-dev-secret' }
Invoke-Switch '/auth/me' $ecobank
```

**Attendu :**

```
200 {"kind":"participant","participantId":"ecobank","clientId":"participant-ecobank","permissions":["payments:send","payments:read"]}
```

**Vérifie :** autorisation fine par participant (Ecobank n'a pas `payments:cancel`).

---

## Test 3 : requête sans jeton

```powershell
Invoke-Switch '/auth/me'
```

**Attendu :** `401 {"message":"missing_token","error":"Unauthorized","statusCode":401}`

---

## Test 4 : jeton falsifié

```powershell
# Jeton arbitraire
Invoke-Switch '/auth/me' 'invalid.token.value'

# Jeton réel dont un caractère est modifié : la signature ne correspond plus
$tampered = $wave.Substring(0, 50) + 'X' + $wave.Substring(51)
Invoke-Switch '/auth/me' $tampered
```

**Attendu (deux fois) :** `401 {"message":"invalid_token","error":"Unauthorized","statusCode":401}`

**Vérifie :** un jeton modifié ou forgé est rejeté (signature RS256 vérifiée via JWKS).

---

## Test 5 : mauvais secret client

```powershell
try {
  Get-Token @{ grant_type='client_credentials'; client_id='participant-wave'; client_secret='wrong-secret' }
} catch {
  "$([int]$_.Exception.Response.StatusCode) $($_.ErrorDetails.Message)"
}
```

**Attendu :** `401 {"error":"unauthorized_client","error_description":"Invalid client or Invalid client credentials"}`

**Vérifie :** les secrets des participants sont vérifiés par Keycloak, jamais par le switch.

---

## Test 6 : opérateur sans le rôle requis

```powershell
$alice = Get-Token @{ grant_type='password'; client_id='backoffice'; username='alice.ops'; password='alice' }
Invoke-Switch '/ops/audit-log' $alice
```

**Attendu :** `403 {"message":"insufficient_rights","error":"Forbidden","statusCode":403}`

**Vérifie :** un opérateur authentifié (`ops-viewer`) n'accède pas à une route réservée à `auditor`.

---

## Test 7 : participant sur une route d'opérateur

```powershell
Invoke-Switch '/ops/audit-log' $wave
```

**Attendu :** `403 {"message":"insufficient_rights","error":"Forbidden","statusCode":403}`

**Vérifie :** un participant, même avec un jeton valide, n'accède pas au back-office.

---

## Test 8 : traçabilité des tentatives refusées

```powershell
$carla = Get-Token @{ grant_type='password'; client_id='backoffice'; username='carla.audit'; password='carla' }
Invoke-Switch '/ops/audit-log' $carla
```

**Attendu :** `200` avec un tableau JSON trié du plus récent au plus ancien, contenant au moins :

| actor | action | outcome | reason |
|---|---|---|---|
| `operator:carla.audit` | `GET /ops/audit-log` | `ALLOWED` | `null` |
| `participant:wave` | `GET /ops/audit-log` | `DENIED` | `missing auditor` |
| `operator:alice.ops` | `GET /ops/audit-log` | `DENIED` | `missing auditor` |

Le champ `roles` peut contenir des rôles par défaut de Keycloak
(`default-roles-switch`, `offline_access`, `uma_authorization`).

Vérification directe en base :

```powershell
docker compose exec postgres psql -U postgres -d switch -c "SELECT actor, action, outcome, reason FROM audit_log ORDER BY id DESC LIMIT 5;"
```

**Vérifie :** toute tentative refusée est enregistrée dans `audit_log` ; les actions
d'opérateur autorisées sont également tracées.

---

## Test 9 : révocation sans redémarrage du switch

**9a. Jeton valide :**

```powershell
$wave = Get-Token @{ grant_type='client_credentials'; client_id='participant-wave'; client_secret='wave-dev-secret' }
Invoke-Switch '/auth/me' $wave
```

**Attendu :** `200`

**9b. Désactivation dans Keycloak :**

Console Keycloak → realm **switch** → **Clients** → `participant-wave` → **Enabled** sur *Off* → **Save**.

**9c. Réutilisation du même jeton après expiration du cache d'introspection (5 s) :**

```powershell
Start-Sleep -Seconds 6
Invoke-Switch '/auth/me' $wave
```

**Attendu :** `401 {"message":"token_revoked","error":"Unauthorized","statusCode":401}`

Le jeton n'est ni expiré ni falsifié : c'est l'introspection qui détecte la désactivation.

**9d. Impossible d'obtenir un nouveau jeton :**

```powershell
try {
  Get-Token @{ grant_type='client_credentials'; client_id='participant-wave'; client_secret='wave-dev-secret' }
} catch {
  "$([int]$_.Exception.Response.StatusCode) $($_.ErrorDetails.Message)"
}
```

**Attendu :** une erreur Keycloak (`400` ou `401`).

**9e. Remise en état :** réactiver `participant-wave` dans la console (**Enabled** sur *On* → **Save**).

**Vérifie :** un participant désactivé dans le fournisseur d'identité est bloqué en 5 s maximum,
sans redémarrage du switch.

---

## Test 10 (facultatif) : jeton expiré

```powershell
$old = Get-Token @{ grant_type='client_credentials'; client_id='participant-orange'; client_secret='orange-dev-secret' }
Start-Sleep -Seconds 310
Invoke-Switch '/auth/me' $old
```

**Attendu :** `401 {"message":"invalid_token","error":"Unauthorized","statusCode":401}`

**Vérifie :** la durée de vie des jetons (5 min) est appliquée via la claim `exp`.

---

## Récapitulatif

| Test | Résultat attendu | Exigence couverte |
|---|---|---|
| 0 | 200 | Route de santé publique |
| 1 | 200, participant `wave` | Authentification machine à machine |
| 2 | 200, sans `payments:cancel` | Autorisation fine par participant |
| 3 | 401 `missing_token` | Seuls les participants autorisés |
| 4 | 401 `invalid_token` | Impossible de falsifier un jeton |
| 5 | 401 (Keycloak) | Le switch ne gère aucun secret |
| 6 | 403 `insufficient_rights` | Opérateur limité à son rôle |
| 7 | 403 `insufficient_rights` | Participant exclu du back-office |
| 8 | Entrées `DENIED` visibles | Tentative refusée tracée |
| 9 | 401 `token_revoked` | Révocation sans redémarrage |
| 10 | 401 `invalid_token` | Durée de vie des jetons |

Les tests 1, 3, 4, 6, 8 et 9 seront automatisés (voir `test/`).
