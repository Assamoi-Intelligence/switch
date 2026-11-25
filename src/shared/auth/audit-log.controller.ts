import { Controller, Get } from '@nestjs/common';
import { AuditService } from './audit.service';
import { RequireRole } from './decorators';

@Controller('ops/audit-log')
export class AuditLogController {
    constructor(private readonly audit: AuditService) {}

    @Get()
    @RequireRole('auditor')
    list() {
        return this.audit.latest(50);
    }
}