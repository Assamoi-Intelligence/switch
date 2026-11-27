import { Injectable } from '@nestjs/common';
import { requireEnv } from '../config';

export interface BlnkResponse {
    status: number,
    body: unknown
}

const BLNK_TIMEOUT_MS = 35_000;

@Injectable()
export class BlnkClient {
    private readonly baseUrl = requireEnv('BLNK_URL');

    async request(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<BlnkResponse> {
        const response = await fetch(`${this.baseUrl}${path}`, {
            method,
            headers: body === undefined ? undefined : {'Content-Type': 'application/json'},
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(BLNK_TIMEOUT_MS)
        });
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text): null };
    }
}

export function blnkErrorMessage(body: unknown): string {
    const b = body as {error?: string, error_detail?: {message: string} } | null;
    return b?.error_detail?.message ?? '';
}