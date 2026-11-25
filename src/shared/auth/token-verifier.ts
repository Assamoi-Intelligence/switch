import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { requireEnv } from '../config';

export interface KeycloakClaims extends JWTPayload {
  azp?: string;
  preferred_username?: string;
  realm_access?: { roles?: string[] };
  resource_access?: Record<string, { roles?: string[] }>;
}

const INTROSPECTION_CACHE_TTL_MS = 5_000;
const INTROSPECTION_CACHE_MAX_ENTRIES = 10_000;

@Injectable()
export class TokenVerifier {
    private readonly issuer = requireEnv('KEYCLOAK_ISSUER');
    private readonly internalUrl = requireEnv('KEYCLOAK_INTERNAL_URL');
    private readonly audience = requireEnv('KEYCLOAK_AUDIENCE');
    private readonly clientId = requireEnv('KEYCLOAK_INTROSPECTION_CLIENT_ID');
    private readonly clientSecret = requireEnv('KEYCLOAK_INTROSPECTION_CLIENT_SECRET');

    // Les clés publiques sont mises en cache par jose et rechargées en cas de rotation.
    private readonly jwks = createRemoteJWKSet(
        new URL(`${this.internalUrl}/protocol/openid-connect/certs`),
    );

    /** jti -> timestamp d'expiration de l'entrée de cache */
    private readonly activeCache = new Map<string, number>();

    async verify(token: string): Promise<KeycloakClaims> {
        let claims: KeycloakClaims;
        try {
            const {payload} = await jwtVerify<KeycloakClaims>(token, this.jwks, {
                issuer: this.issuer,
                audience: this.audience,
                algorithms: ['RS256'],
                clockTolerance: 5
            });
            claims = payload;
        } catch {
            throw new UnauthorizedException('invalid_token');
        }
        if (!(await this.isActive(token, claims.jti))) {
            throw new UnauthorizedException('token_revoked');
        }
        return claims;
    }

    private async isActive(token: string, jti?: string): Promise<boolean> {
        const cacheKey = jti ?? token;
        const cachedUntil = this.activeCache.get(cacheKey);
        if (cachedUntil !== undefined && cachedUntil > Date.now()) return true;

        let response: Response;
        try {
            response = await fetch(`${this.internalUrl}/protocol/openid-connect/token/introspect`, {
                method: 'POST',
                headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Authorization:
                    'Basic ' + Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64'),
                },
                body: new URLSearchParams({ token }),
            });
        } catch {
            // Fail closed : sans confirmation de Keycloak, aucune requête n'est acceptée.
            throw new ServiceUnavailableException('identity_provider_unavailable');
        }
        if (!response.ok) throw new ServiceUnavailableException('identity_provider_unavailable');

        const body = (await response.json()) as { active?: boolean };
        if (body.active !== true) return false;

        this.activeCache.set(cacheKey, Date.now() + INTROSPECTION_CACHE_TTL_MS);
        this.evictExpiredEntries();
        return true;
    }

    private evictExpiredEntries() {
        if (this.activeCache.size < INTROSPECTION_CACHE_MAX_ENTRIES) return;
        const now = Date.now();
        for (const [key, until] of this.activeCache) {
            if ( until <= now ) this.activeCache.delete(key);           
        }
    }

}