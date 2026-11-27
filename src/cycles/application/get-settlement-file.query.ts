import { CycleRepository, SettlementFile } from './ports';

export class GetSettlementFile {
    constructor(private readonly cycles: CycleRepository) {}

    execute(cycleId: number): Promise<SettlementFile | null> {
        return this.cycles.findSettlementFile(cycleId);
    }
}