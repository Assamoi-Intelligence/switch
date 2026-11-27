import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Pool } from 'pg';
import { runMigrations } from './shared/database/migrate';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  const pool = new Pool({connectionString: process.env.DATABASE_URL});
  await runMigrations(pool);
  
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({whitelist: true, forbidNonWhitelisted: true}))
  app.enableShutdownHooks();

  const openApi = new DocumentBuilder()
    .setTitle('Switch de règlement multi-participants')
    .setDescription('Paiements entre participants, limite d’exposition par cycle, règlement net deux fois par jour.')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, openApi));

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
