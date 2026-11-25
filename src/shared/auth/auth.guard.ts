import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { AuditService } from './audit.service';
import { IS_PUBLIC, REQUIRED_PERMISSION, REQUIRED_ROLE } from './decorators';
import { ParticipantDirectory } from './participant-directory';
import { Principal } from './principal';
import { KeycloakClaims, TokenVerifier } from './token-verifier';
import { Observable } from 'rxjs';

const BACKOFFICE_CLIENT_ID = 'backoffice';
const RESOURCE_SERVER_CLIENT_ID = 'switch-api';

type AuthenticatedRequest = Request & { principal?: Principal };

@Injectable()
export class AuthGuard implements CanActivate {

    constructor(
        private readonly reflector: Reflector,
        private readonly verifier: TokenVerifier,
        private readonly participants: ParticipantDirectory,
        private readonly audit: AuditService
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const targets = [context.getHandler(), context.getClass()];
        if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

        const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
        const token = this.extractBearer(req.headers.authorization);
        if (!token) throw new UnauthorizedException('missing_token');
        
        const claims = await this.verifier.verify(token);
        const principal = await this.toPrincipal(claims);
        req.principal = principal;
        const permission = this.reflector.getAllAndOverride<string>(REQUIRED_PERMISSION, targets);
        const role = this.reflector.getAllAndOverride<string>(REQUIRED_ROLE, targets);
        const action = `${req.method} ${req.route?.path ?? req.path}`;

        const permissionGranted = permission === undefined || (principal.kind === 'participant' && principal.permissions.includes(permission));
        const roleGranted = role === undefined || (principal.kind === 'operator' && principal.roles.includes(role));

        if (!permissionGranted || !roleGranted) {
            await this.audit.record({principal, action, outcome: 'DENIED', reason: `missing ${permission ?? role}`});
            throw new ForbiddenException('insufficient_rights');
        }

        if (role !== undefined) await this.audit.record({principal, action, outcome: 'ALLOWED'});
        return true;
    }

    private extractBearer(header?: string): string | undefined {
        const [scheme, token] = (header || '').split(' ');
        return scheme === 'Bearer' && token ? token : undefined; 
    }

    private async toPrincipal(claims: KeycloakClaims): Promise<Principal> {
        const clientId = claims.azp;
        if (!clientId) throw new UnauthorizedException('invalid_token');
        const participantId = await this.participants.findIdByCliendId(clientId);
        if (participantId) {
            return {
                kind: 'participant', 
                participantId, clientId, 
                permissions: claims.resource_access?.[RESOURCE_SERVER_CLIENT_ID]?.roles ?? []
            }
        }
        if (clientId === BACKOFFICE_CLIENT_ID && claims.preferred_username) {
            return {
                kind: 'operator',
                username: claims.preferred_username,
                roles: claims.realm_access?.roles?? []
            }
        }
        throw new UnauthorizedException('unknown_client');
    }
}