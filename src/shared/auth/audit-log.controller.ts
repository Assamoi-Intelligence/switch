import { Controller, Get } from '@nestjs/common';
import { AuditService } from './audit.service';
import { RequireRole } from './decorators';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('auth')
@ApiBearerAuth()
@Controller('ops/audit-log')
export class AuditLogController {
    constructor(private readonly audit: AuditService) {}

    @Get()
    @RequireRole('auditor')
    list() {
        return this.audit.latest(50);
    }
}