import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthController } from './shared/health.controller';
import { DatabaseModule } from './shared/database/database.module';
import { AuthModule } from './shared/auth/auth.module';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
