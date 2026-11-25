export type Principal = | {
    kind: 'participant',
    participantId: string,
    clientId: string,
    permissions: string[]
} | {
    kind: 'operator',
    username: string,
    roles: string[]
}