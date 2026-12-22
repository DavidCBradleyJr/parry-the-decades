declare module 'virtual:models' {
  export const models: Record<'boss' | 'bossLow' | 'player' | 'playerLow', (() => Promise<ArrayBuffer>) | null>;
}
