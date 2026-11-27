import { Inject, Injectable } from "@nestjs/common";
import { ExposureLimitPort, LedgerUnavailableError } from "../application/ports";
import { BlnkClient } from "src/shared/ledger/blnk.client";
import { PG_POOL } from "src/shared/database/database.module";
import { Pool } from "pg";

const LIMIT_CACHE_TTL_MS = 30_000;

interface BlnkIdentity {
  identity_id: string;
  meta_data?: { exposure_limit?: unknown };
}

@Injectable()
export class BlnkExposureLimits implements ExposureLimitPort {
    private readonly cache = new Map<string, {limit: number, until: number}>()
    constructor(private readonly blnk: BlnkClient, @Inject(PG_POOL) private readonly pool: Pool) {}

    async getLimit(participantId: string): Promise<number> {
        const cached = this.cache.get(participantId);
        if (cached && cached.until > Date.now()) return cached.limit;
        const {rows} = await this.pool.query<{blnk_identity_id: string | null}>(
            'SELECT blnk_identity_id FROM participants WHERE id= $1',
            [participantId]
        );
        const identityId = rows[0]?.blnk_identity_id;
        if (!identityId) throw new Error(`Participant ${participantId} is not provisioned in Blnk`);
        let response;
        try {
            response = await this.blnk.request('GET', `/identities/${identityId}`);
        } catch (error) {
            throw new LedgerUnavailableError(`Blnk unreachable: ${(error as Error).message}`);
        }
        if (response.status !== 200) throw new LedgerUnavailableError(`Identity lookup failed: ${response.status}`);
        const limit = Number((response.body as BlnkIdentity).meta_data?.exposure_limit);
        if (!Number.isSafeInteger(limit) || limit < 0) {
            throw new Error(`Invalid exposure_limit for participant ${participantId}`);
        }
        this.cache.set(participantId, {limit, until: Date.now() + LIMIT_CACHE_TTL_MS});
        return limit;
    }
}