import { CurrentPrincipal, RequirePermission } from "src/shared/auth/decorators";
import { CreatePayment } from "../application/create-payment.usecase";
import { BadRequestException, Body, Controller, ForbiddenException, Headers, Post, Res } from "@nestjs/common";
import type { Principal } from "src/shared/auth/principal";
import { CreatePaymentDto } from "./create-payment.dto";
import * as express from 'express';
import { toPaymentResponse } from "./payment.response";
import { toHttpError } from "./payment-http-errors";

const IDEMPOTENCY_KEY_FORMAT = /^[A-Za-z0-9_.:-]{8,100}$/;

@Controller('payments')
export class PaymentsController {
    constructor(private readonly createPayment: CreatePayment) {}

    @Post()
    @RequirePermission('payments:send')
    async create(
        @CurrentPrincipal() principal: Principal,
        @Headers('idempotency-key') idempotencyKey: string | undefined,
        @Body() dto: CreatePaymentDto,
        @Res({ passthrough: true }) response: express.Response
    ) {
        if (principal.kind !== 'participant') throw new ForbiddenException('');
        if (!idempotencyKey || !IDEMPOTENCY_KEY_FORMAT.test(idempotencyKey)) throw new BadRequestException('missing_or_invalid_idempotency_key');
        try {
            const { payment, replayed } = await this.createPayment.execute({
                senderId: principal.participantId,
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
}