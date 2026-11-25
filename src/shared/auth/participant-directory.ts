import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';

@Injectable()
export class ParticipantDirectory {
    constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

    async findIdByCliendId(clientId: string): Promise<string | null> {
        const { rows } = await this.pool.query<{id: string}>(
            'SELECT id FROM participants WHERE keycloak_client_id = $1',
            [clientId]
        );
        return rows[0]?.id ?? null;
    }
}

