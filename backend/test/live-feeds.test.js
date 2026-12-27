import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFeedXml, fetchWithTimeout, stripHtml } from '../src/rssParser.js';
import { mapScienceCategory, normalizeScienceItem, scienceSourcesFromConfig, syncScienceFeeds } from '../src/liveScience.js';
import {
  parseOpportunityFeedUrls, isRelevantOpportunity, classifyOpportunityType,
  mapFeedItemToOpportunity, filterOpportunityItems, createOpportunityFeedService,
} from '../src/liveOpportunities.js';
import {
  parsePressFeedUrls, mapFeedItemToPress, filterPressItems, createPressFeedService,
} from '../src/livePress.js';
import { parseYouTubeUrl, isYouTubeUrl } from '../src/videoUrl.js';
import {
  buildOpenAlexSourcesUrl, mapOpenAlexSourceToJournal,
  fetchOpenAlexJournals, syncOpenAlexJournals,
} from '../src/openAlexJournals.js';
import { SAMPLE_CLEANUP_QUERIES, runSampleCleanup } from '../src/sampleCleanup.js';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Example Science Feed</title>
  <item>
    <title>NASA telescope &amp; star discovery</title>
    <link>https://example.org/news/1</link>
    <description><![CDATA[<p>Astronomers found a <b>new</b> planet in orbit.</p>]]></description>
    <pubDate>Mon, 01 Jun 2026 10:00:00 GMT</pubDate>
    <category>Space</category>
  </item>
  <item>
    <title>Lab experiment on new battery</title>
    <link>https://example.org/news/2</link>
    <description>Simple summary with &amp; entity.</description>
    <pubDate>Tue, 02 Jun 2026 10:00:00 GMT</pubDate>
  </item>
</channel></rss>`;

const RDF = `<?xml version="1.0" encoding="UTF-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/">
  <channel><title>RDF Science</title></channel>
  <item>
    <title>RDF item title</title>
    <link>https://example.org/rdf/1</link>
    <description>RDF summary</description>
  </item>
</rdf:RDF>`;

const ATOM = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom Science</title>
  <entry>
    <title>Atom entry title</title>
    <link rel="alternate" href="https://example.org/atom/1" />
    <id>urn:example:1</id>
    <summary>Atom summary</summary>
    <published>2026-06-03T10:00:00Z</published>
  </entry>
</feed>`;

const fakeResponse = (xml, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => xml,
  json: async () => JSON.parse(xml),
});

test('RSS 2.0, RDF and Atom feeds parse into common items', () => {
  const rss = parseFeedXml(RSS);
  assert.equal(rss.title, 'Example Science Feed');
  assert.equal(rss.items.length, 2);
  assert.equal(rss.items[0].title, 'NASA telescope & star discovery');
  assert.equal(rss.items[0].summary, 'Astronomers found a new planet in orbit.');
  assert.equal(rss.items[0].link, 'https://example.org/news/1');
  assert.equal(rss.items[0].publishedAt, '2026-06-01T10:00:00.000Z');

  const rdf = parseFeedXml(RDF);
  assert.equal(rdf.title, 'RDF Science');
  assert.equal(rdf.items[0].link, 'https://example.org/rdf/1');

  const atom = parseFeedXml(ATOM);
  assert.equal(atom.title, 'Atom Science');
  assert.equal(atom.items[0].link, 'https://example.org/atom/1');
  assert.equal(atom.items[0].guid, 'urn:example:1');
});

test('Bing News RSS unwraps redirect links and keeps News:Source names', () => {
  const bing = parseFeedXml(`<?xml version="1.0"?><rss version="2.0" xmlns:News="https://www.bing.com/news/search?q=x&amp;format=rss"><channel>
    <title>"Tamil Nadu Science Forum" - BingNews</title>
    <item><title>Forum raises science funding issue</title>
      <link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;tid=abc&amp;url=https%3a%2f%2fwww.thehindu.com%2fscience%2farticle1.ece&amp;c=1</link>
      <description>Coverage summary</description>
      <pubDate>Wed, 11 Mar 2026 02:30:00 GMT</pubDate>
      <News:Source>The Hindu</News:Source></item>
  </channel></rss>`);
  assert.equal(bing.items.length, 1);
  assert.equal(bing.items[0].link, 'https://www.thehindu.com/science/article1.ece');
  assert.equal(bing.items[0].sourceName, 'The Hindu');
});

test('RSS parser rejects empty, invalid and unsupported documents', () => {
  assert.throws(() => parseFeedXml(''), /Empty/);
  assert.throws(() => parseFeedXml('<not-xml'), /Invalid/);
  assert.throws(() => parseFeedXml('<root><item>no</item></root>'), /Unsupported/);
  assert.equal(stripHtml('<p>Hello&nbsp;<b>world</b> &amp; friends</p>'), 'Hello world & friends');
});

test('fetchWithTimeout rejects slow, failed and non-ok requests', async () => {
  await assert.rejects(
    fetchWithTimeout('https://example.org/slow', { fetcher: () => new Promise(() => {}), timeoutMs: 20 }),
    /timed out/i,
  );
  await assert.rejects(
    fetchWithTimeout('https://example.org/error', { fetcher: async () => ({ ok: false, status: 503 }) }),
    /HTTP 503/,
  );
  await assert.rejects(
    fetchWithTimeout('https://example.org/network', { fetcher: async () => { throw new Error('offline'); } }),
    /offline/,
  );
  const xml = await fetchWithTimeout('https://example.org/ok', { fetcher: async () => fakeResponse('<ok/>') });
  assert.equal(xml, '<ok/>');
});

test('science items map categories, publishers and source links', () => {
  const mapped = normalizeScienceItem(
    parseFeedXml(RSS).items[0],
    { key: 'nasa', name: 'NASA', defaultCategory: 'Space & Astronomy' },
  );
  assert.equal(mapped.publisher, 'NASA');
  assert.equal(mapped.category, 'Space & Astronomy');
  assert.equal(mapped.sourceUrl, 'https://example.org/news/1');
  assert.equal(mapped.isFeedItem, true);
  assert.equal(mapScienceCategory('Clinical vaccine trial results', 'Research'), 'Biology');
  assert.equal(mapScienceCategory('new catalyst for green chemistry', 'Research'), 'Chemistry');
  assert.equal(mapScienceCategory('unrelated note', 'Research'), 'Research');
});

test('science feed sync keeps good sources when another source fails', async () => {
  const calls = [];
  const queryFn = async (sql, params) => {
    calls.push({ sql, params });
    return { rowCount: 1 };
  };
  const fetcher = async (url) => {
    if (url.includes('bad')) throw new Error('offline host');
    return fakeResponse(RSS);
  };
  const result = await syncScienceFeeds({
    queryFn,
    fetcher,
    sources: [
      { key: 'good', name: 'Good Source', url: 'https://good.example.org/rss', defaultCategory: 'Research', limit: 5 },
      { key: 'bad', name: 'Bad Source', url: 'https://bad.example.org/rss', defaultCategory: 'Research', limit: 5 },
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.partial, true);
  assert.equal(result.totalFetched, 2);
  assert.equal(result.totalWritten, 2);
  assert.equal(result.sources.find((s) => s.key === 'bad').status, 'error');
  assert.match(result.message, /Some live science feeds could not be reached/);
  const inserts = calls.filter((call) => call.sql.includes('INSERT INTO science_items'));
  assert.equal(inserts.length, 2);
  assert.match(inserts[0].sql, /ON CONFLICT \(source_url\)/);
  assert.equal(inserts[0].params[4], 'https://example.org/news/2');
  assert.equal(inserts[0].params[3], 'Good Source');
});

test('science feed sync fails gracefully and empty config is safe', async () => {
  const unusableSources = [{ key: 'x', name: 'X', url: 'https://x.example.org/rss', defaultCategory: 'Research' }];
  const failed = await syncScienceFeeds({
    queryFn: async () => { throw new Error('database should not be called'); },
    fetcher: async () => { throw new Error('no internet'); },
    sources: unusableSources,
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.totalWritten, 0);
  assert.match(failed.message, /could not be reached/);

  const empty = await syncScienceFeeds({ queryFn: async () => { throw new Error('unused'); }, sources: [] });
  assert.equal(empty.ok, false);
  assert.equal(empty.totalFetched, 0);
  assert.match(empty.message, /No live science feed sources are configured/);
  assert.deepEqual(scienceSourcesFromConfig({ liveFeedsEnabled: false, scienceFeedUrls: {} }), []);
});

test('opportunity feed URLs are validated and deduplicated', () => {
  assert.deepEqual(
    parseOpportunityFeedUrls(' https://a.example.org/rss , not-a-url, https://a.example.org/rss, http://b.example.org/feed '),
    ['https://a.example.org/rss', 'http://b.example.org/feed'],
  );
  assert.deepEqual(parseOpportunityFeedUrls(''), []);
});

test('opportunity feed keyword filter and type classification', () => {
  assert.equal(isRelevantOpportunity('Research Associate position at IIT Madras'), true);
  assert.equal(isRelevantOpportunity('Admit card released for CSIR exam'), true);
  assert.equal(isRelevantOpportunity('Astronomers discover a new distant galaxy'), false);
  assert.equal(classifyOpportunityType('Summer internship in science communication'), 'Internship');
  assert.equal(classifyOpportunityType('National scholarship for students'), 'Scholarship');
  assert.equal(classifyOpportunityType('Junior Research Fellow vacancy'), 'Research Vacancy');
  assert.equal(classifyOpportunityType('Government exam notification and admit card'), 'Government Exam');
  assert.equal(classifyOpportunityType('Science fellowship application'), 'Fellowship');
  assert.equal(classifyOpportunityType('Private company hiring scientist'), 'Private Science Job');
  assert.equal(classifyOpportunityType('Recruitment notification for assistant'), 'Government Job');
});

test('opportunity feed items carry source name, original link and feed label', () => {
  const item = mapFeedItemToOpportunity(parseFeedXml(RSS).items[2] || parseFeedXml(RSS).items[0], { name: 'Example Jobs Feed' });
  const mapped = mapFeedItemToOpportunity({
    title: 'Recruitment notification for research assistant',
    link: 'https://example.org/jobs/1',
    summary: 'Apply online for the vacancy.',
    publishedAt: '2026-06-01T10:00:00.000Z',
  }, { name: 'Example Jobs Feed' });
  assert.equal(mapped.isFeedItem, true);
  assert.equal(mapped.sourceName, 'Example Jobs Feed');
  assert.equal(mapped.organization, 'Example Jobs Feed');
  assert.equal(mapped.sourceUrl, 'https://example.org/jobs/1');
  assert.equal(mapped.applyUrl, 'https://example.org/jobs/1');
  assert.match(mapped._id, /^feed-/);
  assert.ok(item === null || item.isFeedItem === true);
  assert.equal(filterOpportunityItems([mapped], { type: 'Research Vacancy', q: 'assistant' }).length, 1);
  assert.equal(filterOpportunityItems([mapped], { type: 'Internship' }).length, 0);
});

test('opportunity feed service caches, refreshes and keeps items when offline', async () => {
  let clock = 1_000_000;
  let fetchCount = 0;
  let shouldFail = false;
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Jobs Feed</title>
    <item><title>Recruitment notification for scientist post</title><link>https://example.org/job/1</link>
    <description>Government job vacancy</description><pubDate>Mon, 01 Jun 2026 10:00:00 GMT</pubDate></item>
    <item><title>New galaxy discovered</title><link>https://example.org/news/2</link><description>Astronomy update</description></item>
    </channel></rss>`;
  const service = createOpportunityFeedService({
    urls: 'https://jobs.example.org/rss',
    ttlMs: 45 * 60 * 1000,
    now: () => clock,
    fetcher: async () => {
      fetchCount += 1;
      if (shouldFail) throw new Error('offline');
      return fakeResponse(xml);
    },
  });

  const first = await service.getItems();
  assert.equal(fetchCount, 1);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].sourceName, 'Jobs Feed');
  assert.equal(first.status.ok, true);
  assert.equal(first.status.configured, true);

  clock += 60 * 1000;
  const cached = await service.getItems();
  assert.equal(fetchCount, 1);
  assert.equal(cached.status.cached, true);

  shouldFail = true;
  const stale = await service.refresh();
  assert.equal(fetchCount, 2);
  assert.equal(stale.items.length, 1);
  assert.equal(stale.status.ok, false);
  assert.equal(stale.status.stale, true);
  assert.ok(stale.status.errors.length > 0);

  clock += 1000;
  const cachedFailure = await service.getItems();
  assert.equal(fetchCount, 2);
  assert.equal(cachedFailure.items.length, 1);

  const labeledService = createOpportunityFeedService({
    urls: 'https://www.freejobalert.com/feed/',
    fetcher: async () => fakeResponse(xml),
  });
  const labeled = await labeledService.getItems();
  assert.equal(labeled.items[0].sourceName, 'FreeJobAlert');
  assert.equal(labeled.items[0].organization, 'FreeJobAlert');

  const emptyService = createOpportunityFeedService({ urls: '', fetcher: async () => { throw new Error('unused'); } });
  const empty = await emptyService.getItems();
  assert.equal(empty.items.length, 0);
  assert.equal(empty.status.configured, false);
});

test('partial feed failure retries sooner than the full cache TTL', async () => {
  let clock = 1_000_000;
  let fetchCount = 0;
  const service = createOpportunityFeedService({
    urls: 'https://jobs.example.org/rss,https://jobs.example.org/broken',
    ttlMs: 45 * 60 * 1000,
    now: () => clock,
    fetcher: async (url) => {
      fetchCount += 1;
      if (String(url).includes('broken')) throw new Error('offline');
      return fakeResponse(RSS);
    },
  });
  const first = await service.getItems();
  assert.equal(fetchCount, 2);
  assert.equal(first.status.partial, true);
  clock += 60 * 1000;
  await service.getItems();
  assert.equal(fetchCount, 2);
  clock += 5 * 60 * 1000;
  await service.getItems();
  assert.equal(fetchCount, 4);
});

test('press feed URLs are validated and deduplicated', () => {
  assert.deepEqual(
    parsePressFeedUrls(' https://tnsf.co.in/category/announcements/feed/ , not-a-url, https://tnsf.co.in/category/announcements/feed/, http://news.example.org/rss '),
    ['https://tnsf.co.in/category/announcements/feed/', 'http://news.example.org/rss'],
  );
  assert.deepEqual(parsePressFeedUrls(''), []);
});

test('press feed items map with source, category and searchable fields', () => {
  const official = mapFeedItemToPress({
    title: 'Announcement 1',
    link: 'https://tnsf.co.in/announcement-1/',
    summary: '<p>Science announcement for members.</p>',
    publishedAt: '2024-12-11T06:41:59.000Z',
  }, { name: 'Announcements – TNSF', publisher: 'Announcements – TNSF', category: 'TNSF Official Announcement' });
  assert.equal(official.isFeedItem, true);
  assert.equal(official.sourceType, 'feed');
  assert.equal(official.category, 'TNSF Official Announcement');
  assert.equal(official.sourceName, 'Announcements – TNSF');
  assert.equal(official.sourceUrl, 'https://tnsf.co.in/announcement-1/');
  assert.match(official._id, /^press-/);
  assert.match(official.slug, /^feed-[0-9a-f]{16}$/);
  assert.equal(official.summary, 'Science announcement for members.');

  const news = mapFeedItemToPress({
    title: 'TNSF to conduct summer camp',
    link: 'https://news.example.org/tnsf-camp',
    summary: 'Camp details',
    sourceName: 'The Hindu',
    publishedAt: '2026-04-20T07:00:00.000Z',
  }, { name: 'Google News', category: 'TNSF in the News' });
  assert.equal(news.sourceName, 'The Hindu');

  assert.equal(filterPressItems([official, news], { category: 'TNSF Official Announcement' }).length, 1);
  assert.equal(filterPressItems([official, news], { q: 'summer camp' }).length, 1);
  assert.equal(filterPressItems([official, news], { category: 'TNSF in the News', q: 'announcement' }).length, 0);
  assert.equal(mapFeedItemToPress({ title: 'No link' }, {}), null);
});

test('press feed service caches, refreshes and keeps items offline', async () => {
  let clock = 1_000_000;
  let fetchCount = 0;
  let shouldFail = false;
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Announcements – TNSF</title>
    <item><title>Announcement 1</title><link>https://tnsf.co.in/announcement-1/</link>
    <description>Science announcement</description><pubDate>Wed, 11 Dec 2024 06:41:59 +0000</pubDate></item>
    </channel></rss>`;
  const service = createPressFeedService({
    urls: 'https://tnsf.co.in/category/announcements/feed/',
    ttlMs: 45 * 60 * 1000,
    now: () => clock,
    fetcher: async () => {
      fetchCount += 1;
      if (shouldFail) throw new Error('offline');
      return fakeResponse(xml);
    },
  });

  const first = await service.getItems();
  assert.equal(fetchCount, 1);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].category, 'TNSF Official Announcement');
  assert.equal(first.items[0].sourceName, 'Announcements – TNSF');
  assert.equal(first.status.ok, true);
  assert.equal(first.status.configured, true);

  clock += 60 * 1000;
  const cached = await service.getItems();
  assert.equal(fetchCount, 1);
  assert.equal(cached.status.cached, true);

  shouldFail = true;
  const stale = await service.refresh();
  assert.equal(fetchCount, 2);
  assert.equal(stale.items.length, 1);
  assert.equal(stale.status.ok, false);
  assert.equal(stale.status.stale, true);
  assert.ok(stale.status.errors.length > 0);

  const emptyService = createPressFeedService({ urls: '', fetcher: async () => { throw new Error('unused'); } });
  const empty = await emptyService.getItems();
  assert.equal(empty.items.length, 0);
  assert.equal(empty.status.configured, false);
});

test('YouTube video links are validated and normalised', () => {
  const id = 'dQw4w9WgXcQ';
  const canonical = `https://www.youtube.com/watch?v=${id}`;
  for (const url of [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&list=PL123`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?t=10`,
    `https://www.youtube.com/shorts/${id}?feature=share`,
    `https://www.youtube.com/live/${id}?si=abc`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
    `http://www.youtube.com/watch?v=${id}`,
  ]) {
    assert.equal(parseYouTubeUrl(url), canonical, url);
    assert.equal(isYouTubeUrl(url), true, url);
  }
  for (const url of [
    '', null, 'not a url', 'https://example.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=short', 'https://youtu.be/short',
    'https://www.youtube.com/channel/UC1234567890', 'ftp://youtube.com/watch?v=dQw4w9WgXcQ',
    'javascript:alert(1)', 'https://user:pass@youtube.com/watch?v=dQw4w9WgXcQ',
  ]) {
    assert.equal(parseYouTubeUrl(url), null, String(url));
    assert.equal(isYouTubeUrl(url), false, String(url));
  }
});

test('OpenAlex URL builder, journal mapping and sync', async () => {
  const url = buildOpenAlexSourcesUrl({ page: 2, perPage: 50, apiKey: 'k', mailto: 'a@example.org' });
  assert.match(url, /filter=type%3Ajournal/);
  assert.match(url, /page=2/);
  assert.match(url, /api_key=k/);
  assert.match(url, /mailto=a%40example.org/);

  const mapped = mapOpenAlexSourceToJournal({
    id: 'https://openalex.org/S123',
    display_name: 'Indian Journal of Science',
    host_organization_name: 'Indian Academy',
    is_oa: true,
    country_code: 'IN',
    homepage_url: 'https://journal.example.org/',
    issn_l: '1234-5678',
    works_count: 1200,
    topics: [{ field: { display_name: 'Physics' } }],
  });
  assert.equal(mapped.openalexId, 'https://openalex.org/S123');
  assert.equal(mapped.scope, 'Indian');
  assert.equal(mapped.discipline, 'Physics');
  assert.equal(mapped.accessType, 'Open Access');
  assert.ok(mapped.description.includes('OpenAlex'));
  assert.equal(mapOpenAlexSourceToJournal({ id: '', display_name: 'Missing' }), null);

  const calls = [];
  const queryFn = async (sql, params) => {
    calls.push({ sql, params });
    return { rowCount: 1 };
  };
  const fetcher = async () => fakeResponse(JSON.stringify({
    results: [{ id: 'https://openalex.org/S1', display_name: 'Journal One', is_oa: true, works_count: 5 }],
  }));
  const fetched = await fetchOpenAlexJournals({ fetcher, pages: 1, perPage: 100 });
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0].name, 'Journal One');

  const synced = await syncOpenAlexJournals({ queryFn, fetcher, pages: 1, perPage: 100 });
  assert.equal(synced.ok, true);
  assert.equal(synced.totalWritten, 1);
  assert.ok(calls.some((call) => call.sql.includes('ON CONFLICT (openalex_id)')));
  assert.ok(calls.some((call) => call.sql.includes('DELETE FROM journal_entries')));

  const failed = await syncOpenAlexJournals({
    queryFn: async () => { throw new Error('database should not be called'); },
    fetcher: async () => { throw new Error('offline'); },
    pages: 1,
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.totalWritten, 0);
  assert.match(failed.message, /could not be refreshed/);

  const noResults = await fetchOpenAlexJournals({
    fetcher: async () => fakeResponse(JSON.stringify({ results: [] })),
    pages: 1,
  });
  assert.deepEqual(noResults, []);
});

test('sample cleanup covers every seeded sample table and is repeatable', async () => {
  const requiredKeys = [
    'articles', 'issues', 'science_items', 'opportunities', 'programs', 'student_projects',
    'press_releases', 'history_timeline', 'forum_members', 'ticker_headlines',
    'academy_profiles', 'journal_entries', 'live_sessions', 'videos', 'contests',
    'community_posts', 'notifications',
  ];
  assert.deepEqual(SAMPLE_CLEANUP_QUERIES.map((step) => step.key).sort(), requiredKeys.slice().sort());
  for (const step of SAMPLE_CLEANUP_QUERIES) {
    assert.match(step.sql, new RegExp(`^DELETE FROM ${step.table}\\b`));
    assert.match(step.sql, /WHERE/);
  }
  const execute = async (sql) => ({ rowCount: sql.includes('science_items') ? 2 : 1 });
  const first = await runSampleCleanup({ query: execute });
  assert.equal(first.total, SAMPLE_CLEANUP_QUERIES.length + 1);
  assert.equal(first.counts.science_items, 2);
  const zero = await runSampleCleanup({ query: async () => ({ rowCount: 0 }) });
  assert.equal(zero.total, 0);
  await assert.rejects(runSampleCleanup(null), /PostgreSQL client/);
});
