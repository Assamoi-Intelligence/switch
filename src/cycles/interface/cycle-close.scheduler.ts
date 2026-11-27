import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CloseCycle } from '../application/close-cycle.usecase';

@Injectable()
export class CycleCloseScheduler {
    private readonly logger = new Logger(CycleCloseScheduler.name);

    constructor(private readonly closeCycle: CloseCycle) {}

    @Cron(process.env.CYCLE_CLOSE_CRON ?? '0 0,12 * * *', {
      name: 'cycle-close',
      timeZone: process.env.CYCLE_TIMEZONE ?? 'Africa/Abidjan',
    })
    async run(): Promise<void> {
      try {
        const file = await this.closeCycle.execute('system:scheduler');
        this.logger.log(`Cycle ${file.cycleId} closed (checksum ${file.checksum})`);
      } catch (err) {
        this.logger.error(`Scheduled cycle close failed: ${(err as Error).message}`);
      }
    }
}
