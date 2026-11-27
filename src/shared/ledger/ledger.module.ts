import { Global, Module } from "@nestjs/common";
import { BlnkClient } from "./blnk.client";
import { BlnkProvisioning } from "./blnk-provisioning.service";

@Global()
@Module({
    providers: [BlnkClient, BlnkProvisioning],
    exports: [BlnkClient]
})
export class LedgerModule {}