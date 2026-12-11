import type { BrowserContext, Page } from '@playwright/test';

/** Our own static servers. Everything else must go through a mirror route. */
const LOCAL_ORIGIN = /^http:\/\/127\.0\.0\.1:\d+\//;
/**
 * A page's own in-memory objects, never the network. WebKit's routing sees a
 * fetch of one (an imported file read through its object URL); Chromium's
 * does not.
 */
const IN_MEMORY = /^(blob|data):/;

/**
 * The fallback route: lets requests to the local servers through and aborts
 * anything else. Registered before the mirror, so the mirror's routes (which
 * Playwright tries first, newest first) answer its hosts and this answers the
 * rest. A test fails at teardown if anything was blocked: no spec may reach
 * the real network.
 */
export class NetworkGuard {
  readonly blocked: string[] = [];

  async attach(context: BrowserContext): Promise<void> {
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (LOCAL_ORIGIN.test(url) || IN_MEMORY.test(url)) return route.fallback();
      this.blocked.push(url);
      return route.abort('blockedbyclient');
    });
  }

  assertClean(): void {
    if (this.blocked.length > 0) {
      throw new Error(
        `Requests left the harness (add a route or a mirror rule):\n${this.blocked.join('\n')}`,
      );
    }
  }
}

export interface ConsoleEntry {
  kind: 'console' | 'pageerror';
  text: string;
  /** For console messages, `msg.location().url`; for a failed resource, that resource. */
  url: string;
  /** Set once a reload or navigation has replaced the document that logged it, or its page closed. */
  documentGone?: boolean;
}

/**
 * Collects console errors and uncaught page errors from every page of the
 * contexts it watches, and fails the test at teardown on any it was not told
 * to expect.
 *
 * "Failed to load resource" messages carry the resource only in
 * `msg.location().url`, so they are allowed by URL ({@link allowResource});
 * other messages by text ({@link allow}), anywhere or only from a document
 * since torn down ({@link allowFromLeftDocument}). A CSP violation is never
 * allowed, which makes every spec a check of the enforced policy too.
 */
export class ConsoleGuard {
  readonly entries: ConsoleEntry[] = [];
  private readonly textRules: RegExp[] = [];
  private readonly leftDocumentRules: RegExp[] = [];
  private readonly resourceRules: Array<(url: string, text: string, index: number) => boolean> = [];
  /** Per page, the entries its current document has logged. */
  private readonly byDocument = new Map<Page, ConsoleEntry[]>();

  watch(context: BrowserContext): void {
    // A new document's DOMContentLoaded comes after the old one is gone, and
    // after everything it logged on its way out.
    const track = (page: Page) => {
      const leave = () => {
        for (const entry of this.byDocument.get(page) ?? []) entry.documentGone = true;
        this.byDocument.delete(page);
      };
      page.on('domcontentloaded', leave);
      page.on('close', leave);
    };
    for (const page of context.pages()) track(page);
    context.on('page', track);
    const note = (entry: ConsoleEntry, page: Page | null) => {
      this.entries.push(entry);
      if (page === null) return;
      const logged = this.byDocument.get(page);
      if (logged === undefined) this.byDocument.set(page, [entry]);
      else logged.push(entry);
    };
    context.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      note({ kind: 'console', text: msg.text(), url: msg.location().url }, msg.page());
    });
    context.on('weberror', (webError) => {
      const err = webError.error();
      const page = webError.page();
      note({ kind: 'pageerror', text: err.stack ?? err.message, url: page?.url() ?? '' }, page);
    });
  }

  /** Expects console errors (and page errors) whose text matches `pattern`. */
  allow(pattern: RegExp): void {
    this.textRules.push(pattern);
  }

  /**
   * Expects errors whose text matches `pattern` only from a document a reload
   * or navigation has since replaced (or whose page closed): what a page logs
   * as it is torn down. The same text from a page still open fails the test.
   */
  allowFromLeftDocument(pattern: RegExp): void {
    this.leftDocumentRules.push(pattern);
  }

  /**
   * Expects "Failed to load resource" for what `match` accepts: the resource
   * URL, the error text, and the entry's index in {@link entries} (so a rule
   * can be limited to a stretch of the test).
   */
  allowResource(match: (url: string, text: string, index: number) => boolean): void {
    this.resourceRules.push(match);
  }

  unexpected(): ConsoleEntry[] {
    return this.entries.filter((entry, index) => {
      if (/Refused to|Content Security Policy/.test(entry.text)) return true;
      if (
        entry.kind === 'console' &&
        entry.text.startsWith('Failed to load resource') &&
        this.resourceRules.some((match) => match(entry.url, entry.text, index))
      ) {
        return false;
      }
      if (entry.documentGone === true && this.leftDocumentRules.some((p) => p.test(entry.text))) {
        return false;
      }
      return !this.textRules.some((pattern) => pattern.test(entry.text));
    });
  }

  assertClean(): void {
    const bad = this.unexpected();
    if (bad.length > 0) {
      const lines = bad.map((e) => `[${e.kind}] ${e.text}${e.url === '' ? '' : ` (${e.url})`}`);
      throw new Error(`Unexpected console errors:\n${lines.join('\n')}`);
    }
  }
}
