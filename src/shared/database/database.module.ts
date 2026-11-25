import { Global, Inject, Module, OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";

export const PG_POOL = Symbol('PG_POOL');

@Global()
@Module({
    providers: [
        { provide: PG_POOL, useFactory: () => new Pool({connectionString: process.env.DATABASE_URL, max: 20}) }
    ],
    exports: [PG_POOL]
})
export class DatabaseModule implements OnApplicationShutdown {

    constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

    async onApplicationShutdown(signal?: string) {
        await this.pool.end();      
    }
}
