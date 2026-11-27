import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Pool } from 'pg';
import { requireEnv } from '../config';
import { PG_POOL } from '../database/database.module';
import { BlnkClient, blnkErrorMessage } from './blnk.client';

@Injectable()
export class BlnkProvisioning implements OnApplicationBootstrap {
    private readonly logger = new Logger(BlnkProvisioning.name);

    constructor(
        private readonly blnk: BlnkClient,
        @Inject(PG_POOL) private readonly pool: Pool
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        const initialLimits = JSON.parse(requireEnv('INITIAL_EXPOSURE_LIMITS')) as Record<string, number>;
        const { rows } = await this.pool.query<{id: string, name: string}>('SELECT id, name FROM participants WHERE blnk_identity_id IS NULL');
        for (const participant of rows) {
            const limit = initialLimits[participant.id];
            if (!Number.isSafeInteger(limit) || limit < 0) {
                throw new Error(`Missing or invalid initial exposure limit for participant ${participant.id}`);
            }

            const response = await this.blnk.request('POST', '/identities', {
                identity_type: 'organization',
                organization_name: participant.name,
                category: 'switch_participant',
                meta_data: { participant_id: participant.id, exposure_limit: limit }
            });
            const {body, status} = response;
            if (status < 200 || status >= 300) {
                throw new Error(`Blnk identity creation failed for ${participant.id}: ${status} ${blnkErrorMessage(body)}`);
            }

            const identityId = (body as {identity_id: string}).identity_id;
            await this.pool.query(
                'UPDATE participants SET blnk_identity_id = $1 WHERE id = $2 AND blnk_identity_id IS NULL',
                [identityId, participant.id]
            );
            this.logger.log(`Participant ${participant.id} provisioned in Blnk (exposure limit ${limit})`);
        }
    }
}