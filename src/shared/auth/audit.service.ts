import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { Principal } from './principal';

export interface AuditEntry {
    principal: Principal,
    action: string,
    resource?: string,
    outcome: 'ALLOWED' | 'DENIED',
    reason?: string,   
}

@Injectable()
export class AuditService {
    constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

    async record(entry: AuditEntry): Promise<void> {
        const p = entry.principal;
        const actor = p.kind === 'participant' ? `participant:${p.participantId}` : `operator:${p.username}`;
        const roles = p.kind === 'participant' ? p.permissions : p.roles;

        await this.pool.query(
            'INSERT INTO audit_log (actor, roles, action, resource, outcome, reason) VALUES ($1, $2, $3, $4, $5, $6)',
            [actor, roles, entry.action, entry.resource ?? null, entry.outcome, entry.reason ?? null]
        );
    }

    async latest(limit = 50) {
        const { rows } = await this.pool.query(
            'SELECT * FROM audit_log ORDER BY id DESC LIMIT $1',
            [limit]
        );
        return rows;
    }
}