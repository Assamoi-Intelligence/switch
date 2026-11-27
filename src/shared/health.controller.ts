import { Controller, Get } from "@nestjs/common";
import { Public } from "./auth/decorators";
import { ApiTags } from "@nestjs/swagger";

@ApiTags('health')
@Controller('health')
export class HealthController {
    @Public()
    @Get()
    check() {
        return { status: 'ok' };
    }
}