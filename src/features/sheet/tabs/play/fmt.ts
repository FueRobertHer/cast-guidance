/** A modifier for a dice expression, whose parser reads a hyphen; on screen, see `signed`. */
export const fmt = (n: number) => `${n >= 0 ? '+' : ''}${n}`;
