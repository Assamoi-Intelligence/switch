import { Controller, Get, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
import { CurrentPrincipal, RequireRole } from '../../shared/auth/decorators';
import type { Principal } from '../../shared/auth/principal';
import { CloseCycle } from '../application/close-cycle.usecase';
import { GetSettlementFile } from '../application/get-settlement-file.query';
import { toHttpError } from './cycle-http-errors';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('cycles (back-office)')
@ApiBearerAuth()
@Controller('ops/cycles')
export class CyclesController {
  constructor(
    private readonly closeCycle: CloseCycle,
    private readonly getSettlementFile: GetSettlementFile,
  ) {}

  @Post('close')
  @RequireRole('settlement-operator')
  async close(@CurrentPrincipal() principal: Principal) {
    const actor = principal.kind === 'operator' ? `operator:${principal.username}` : 'unknown';
    try {
      return await this.closeCycle.execute(actor);
    } catch (err) {
      throw toHttpError(err);
    }
  }

  @Get(':id/settlement')
  @RequireRole('ops-viewer')
  async settlement(@Param('id', ParseIntPipe) cycleId: number) {
    const file = await this.getSettlementFile.execute(cycleId);
    if (!file) throw new NotFoundException('settlement_not_found');
    return file;
  }
}
