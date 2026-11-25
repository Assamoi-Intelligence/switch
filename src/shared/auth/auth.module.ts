import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditLogController } from './audit-log.controller';
import { AuditService } from './audit.service';
import { AuthGuard } from './auth.guard';
import { MeController } from './me.controller';
import { ParticipantDirectory } from './participant-directory';
import { TokenVerifier } from './token-verifier';

@Module({
    providers: [
        TokenVerifier,
        ParticipantDirectory,
        AuditService,
        { provide: APP_GUARD, useClass: AuthGuard },
    ],
    controllers: [MeController, AuditLogController],
    exports: [AuditService],
})
export class AuthModule {}