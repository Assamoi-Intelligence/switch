import { ConflictException, InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import { SettlementInvariantViolation } from '../domain/settlement';
import { NoCycleToCloseError, PendingPaymentsTimeoutError } from '../application/close-cycle.usecase';
import { ClosingInProgressError } from '../application/ports';

export function toHttpError(err: unknown): unknown {
  if (err instanceof ClosingInProgressError) {
    return new ConflictException({ code: 'CLOSING_IN_PROGRESS', message: err.message });
  }
  if (err instanceof NoCycleToCloseError) {
    return new ConflictException({ code: 'NO_CYCLE_TO_CLOSE', message: err.message });
  }
  if (err instanceof PendingPaymentsTimeoutError) {
    return new ServiceUnavailableException({ code: 'PENDING_PAYMENTS', message: err.message });
  }
  if (err instanceof SettlementInvariantViolation) {
    return new InternalServerErrorException({ code: 'SETTLEMENT_INVARIANT_VIOLATION', message: err.message });
  }
  return err;
}
