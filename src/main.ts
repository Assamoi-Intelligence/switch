import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Pool } from 'pg';
import { runMigrations } from './shared/database/migrate';

async function bootstrap() {
  const pool = new Pool({connectionString: process.env.DATABASE_URL});
  await runMigrations(pool);
  
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
