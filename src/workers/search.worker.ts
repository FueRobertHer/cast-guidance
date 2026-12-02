import MiniSearch from 'minisearch';
import type {
  SearchDoc,
  SearchErrorPhase,
  SearchWorkerRequest,
  SearchWorkerResponse,
} from '@/data5e/search/protocol';
import {
  clampDocs,
  clampLimit,
  clampQuery,
  pageAllowedHits,
  rankSearchHits,
  SEARCH_FIELDS,
  STORE_FIELDS,
} from '@/data5e/search/protocol';

const options = {
  fields: [...SEARCH_FIELDS],
  storeFields: [...STORE_FIELDS],
  searchOptions: { prefix: true, fuzzy: 0.15 },
};

let index: MiniSearch<SearchDoc> | null = null;

const post = (msg: SearchWorkerResponse) => postMessage(msg);

self.onmessage = (ev: MessageEvent<SearchWorkerRequest>) => {
  const msg = ev.data;
  try {
    switch (msg.kind) {
      case 'load':
        index = MiniSearch.loadJSON<SearchDoc>(msg.serialized, options);
        post({ kind: 'ready' });
        break;
      case 'build':
        index = new MiniSearch<SearchDoc>(options);
        // The client already clamps; this is the second line, see protocol.ts.
        index.addAll(clampDocs(msg.docs));
        post({ kind: 'ready', serialized: JSON.stringify(index) });
        break;
      case 'query': {
        const q = clampQuery(msg.q);
        const raw =
          index === null
            ? []
            : (index.search(q) as unknown as Array<SearchDoc & { score: number }>);
        const ranked = rankSearchHits(raw, q);
        // Filters the whole ranked list before taking a page; see pageAllowedHits.
        const { hits, hiddenCount } = pageAllowedHits(ranked, msg.sources, clampLimit(msg.limit));
        post({ kind: 'results', id: msg.id, hits, hiddenCount });
        break;
      }
    }
  } catch (err) {
    // Say what failed, not just that something did. A serialized index that no
    // longer decodes (a truncated write, a MiniSearch format change) is the one
    // failure the client can repair on its own, and it can only tell that from
    // the phase: the same message text arrives for a build that ran out of
    // memory, where throwing the cache away would cost a good index for nothing.
    const phase: SearchErrorPhase =
      msg.kind === 'load' ? 'load' : msg.kind === 'build' ? 'build' : 'query';
    post({
      kind: 'error',
      phase,
      id: msg.kind === 'query' ? msg.id : undefined,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
