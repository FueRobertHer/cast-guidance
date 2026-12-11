export type NoticeTone = 'info' | 'good' | 'warn';

export interface Notice {
  title: string;
  /** Optional secondary line (for example a bulleted-into-one-line rest summary). */
  detail?: string;
  tone: NoticeTone;
}
