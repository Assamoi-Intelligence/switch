export function positionIndicator(participantId: string, cycleId: number): string {
    return `@${participantId}_c${cycleId}`;
}