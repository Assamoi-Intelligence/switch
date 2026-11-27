import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Pool } from 'pg';
import { runMigrations } from './shared/database/migrate';
import { ValidationPipe } from '@nestjs/common';

async function bootstrap() {
  const pool = new Pool({connectionString: process.env.DATABASE_URL});
  await runMigrations(pool);
  
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({whitelist: true, forbidNonWhitelisted: true}))
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
