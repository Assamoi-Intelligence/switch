import { CurrentPrincipal, RequirePermission } from "src/shared/auth/decorators";
import { AuditService } from "src/shared/auth/audit.service";
import { CreatePayment } from "../application/create-payment.usecase";
import { GetPayment } from "../application/get-payment.query";
import { CancelPayment } from "../application/cancel-payment.usecase";
import { PaymentAccessDenied } from "../domain/payment";
import { BadRequestException, Body, Controller, ForbiddenException, Get, Headers, Param, Post, Res } from "@nestjs/common";
import type { Principal } from "src/shared/auth/principal";
import { CreatePaymentDto } from "./create-payment.dto";
import * as express from 'express';
import { ApiBearerAuth, ApiHeader, ApiResponse, ApiTags } from "@nestjs/swagger";
import { PaymentResponse, toPaymentResponse } from "./payment.response";
import { toHttpError } from "./payment-http-errors";

const IDEMPOTENCY_KEY_FORMAT = /^[A-Za-z0-9_.:-]{8,100}$/;

type ParticipantPrincipal = Extract<Principal, { kind: 'participant' }>;

@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
    constructor(
        private readonly createPayment: CreatePayment,
        private readonly getPayment: GetPayment,
        private readonly cancelPayment: CancelPayment,
        private readonly audit: AuditService
    ) {}

    @Post()
    @RequirePermission('payments:send')
    @ApiHeader({ name: 'Idempotency-Key', required: true, description: '8 à 100 caractères, unique par paiement' })
    @ApiResponse({ status: 201, type: PaymentResponse, description: 'Paiement accepté ou refusé (voir status)' })
    @ApiResponse({ status: 202, type: PaymentResponse, description: 'Issue du ledger inconnue, paiement PENDING' })
    @ApiResponse({ status: 200, type: PaymentResponse, description: 'Rejeu : paiement d’origine (Idempotent-Replayed: true)' })
    @ApiResponse({ status: 409, description: 'IDEMPOTENCY_KEY_REUSED' })
    @ApiResponse({ status: 422, description: 'Règle métier violée' })
    async create(
        @CurrentPrincipal() principal: Principal,
        @Headers('idempotency-key') idempotencyKey: string | undefined,
        @Body() dto: CreatePaymentDto,
        @Res({ passthrough: true }) response: express.Response
    ) {
        const participant = requireParticipant(principal);
        if (!idempotencyKey || !IDEMPOTENCY_KEY_FORMAT.test(idempotencyKey)) throw new BadRequestException('missing_or_invalid_idempotency_key');
        try {
            const { payment, replayed } = await this.createPayment.execute({
                senderId: participant.participantId,
                receiverId: dto.receiverId,
                amount: dto.amount,
                currency: dto.currency,
                idempotencyKey
            });

            if (replayed) response.status(200).setHeader('Idempotent-Replayed', 'true');
            else response.status(payment.status === 'PENDING' ? 202 : 201);
            return toPaymentResponse(payment);
        } catch (error) {
            throw toHttpError(error);
        }
    }

    @Get(':reference')
    @RequirePermission('payments:read')
    @ApiResponse({ status: 200, type: PaymentResponse })
    @ApiResponse({ status: 403, description: 'NOT_PAYMENT_PARTY' })
    @ApiResponse({ status: 404, description: 'PAYMENT_NOT_FOUND' })
    async get(@CurrentPrincipal() principal: Principal, @Param('reference') reference: string) {
        const participant = requireParticipant(principal);
        try {
            return toPaymentResponse(await this.getPayment.execute(reference, participant.participantId));
        } catch (error) {
            throw await this.toHttpErrorWithAudit(error, participant, 'GET /payments/:reference', reference);
        }
    }

    @Post(':reference/cancel')
    @RequirePermission('payments:cancel')
    @ApiResponse({ status: 200, type: PaymentResponse, description: 'Paiement annulé' })
    @ApiResponse({ status: 202, type: PaymentResponse, description: 'Annulation en cours (CANCELLING)' })
    @ApiResponse({ status: 403, description: 'NOT_PAYMENT_PARTY' })
    @ApiResponse({ status: 409, description: 'PAYMENT_NOT_CANCELLABLE, CYCLE_CLOSED, CANCELLATION_EXCEEDS_RECEIVER_LIMIT' })
    async cancel(
        @CurrentPrincipal() principal: Principal,
        @Param('reference') reference: string,
        @Res({ passthrough: true }) response: express.Response
    ) {
        const participant = requireParticipant(principal);
        try {
            const { payment, alreadyCancelled } = await this.cancelPayment.execute(reference, participant.participantId);
            response.status(payment.status === 'CANCELLING' ? 202 : 200);
            if (alreadyCancelled) response.setHeader('Idempotent-Replayed', 'true');
            return toPaymentResponse(payment);
        } catch (error) {
            throw await this.toHttpErrorWithAudit(error, participant, 'POST /payments/:reference/cancel', reference);
        }
    }

    private async toHttpErrorWithAudit(error: unknown, principal: ParticipantPrincipal, action: string, reference: string): Promise<unknown> {
        if (!(error instanceof PaymentAccessDenied)) return toHttpError(error);
        await this.audit.record({
            principal,
            action,
            resource: `payment:${reference}`,
            outcome: 'DENIED',
            reason: 'not_payment_party',
        });
        return new ForbiddenException({ code: 'NOT_PAYMENT_PARTY', message: 'Access to this payment is denied' });
    }
}

function requireParticipant(principal: Principal): ParticipantPrincipal {
    if (principal.kind !== 'participant') throw new ForbiddenException('');
    return principal;
}
