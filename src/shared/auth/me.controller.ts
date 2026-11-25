import { Controller, Get } from '@nestjs/common';
import { CurrentPrincipal } from './decorators';
import type { Principal } from './principal';

@Controller('auth')
export class MeController {

    @Get('me')
    me(@CurrentPrincipal() principal: Principal): Principal {
        return principal;
    }
}