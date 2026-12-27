import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretReport, scanQuetext } from '../src/quetext.js';

const submission = { owner: 'member1', title: 'Survey', text: 'An independent classroom observation. '.repeat(20) };
const complete = { id: 'abc', status: 'completed', percentage: 100, score: 0, matches: [] };
test('strict completed report decision and source handling', () => {
  for (const score of [0,null]) assert.equal(interpretReport({...complete,score},'abc').status,'clear');
  for (const change of [{score:1},{matches:[{input_text_match:'matching passage',source:{url:'https://example.org/source'}}]}]) {
    assert.equal(interpretReport({...complete,...change},'abc').status,'match');
  }
  for (const change of [{percentage:90},{score:'0'},{matches:null},{id:'other'},{status:'failed'}]) {
    assert.throws(()=>interpretReport({...complete,...change},'abc'));
  }
});
test('submits full text once and resumes same report through pending, failure and completion', async () => {
  let saved, created = 0, stage = 'pending';
  const store = { findById: async () => saved, create: async row => (saved = {...row,save:async()=>{}}) };
  const options = {key:'fixture',store,pause:async()=>{},fetcher:async (url, opts)=>{
    assert.equal(opts.headers['X-API-Key'],'fixture');
    if (opts.method === 'POST') {
      ++created;
      assert.equal(url,'https://www.quetext.com/api/v2/report');
      assert.deepEqual(JSON.parse(opts.body),{title:submission.title,text:submission.text});
      return Response.json({status:true,data:{id:'abc'}});
    }
    assert.equal(url,'https://www.quetext.com/api/v2/report/abc');
    if (stage === 'failed') return Response.json({}, {status:429});
    return Response.json({status:true,data:stage === 'clear' ? complete : {id:'abc',status:'in-progress'}});
  }};
  assert.equal((await scanQuetext(submission,options)).status,'pending');
  stage='failed'; assert.equal((await scanQuetext(submission,options)).status,'unavailable');
  stage='clear'; assert.equal((await scanQuetext(submission,options)).status,'clear');
  assert.equal(created,1);
});
test('missing credentials hold publication', async () => {
  assert.equal((await scanQuetext(submission,{key:''})).status,'unavailable');
});
test('expired reservation is reclaimed while an active concurrent scan returns pending', async () => {
  let posts = 0;
  const fetcher = async (url, opts) => {
    if (opts.method === 'POST') {
      posts++;
      return Response.json({ status: true, data: { id: 'abc' } });
    }
    return Response.json({ status: true, data: complete });
  };
  // Two requests both saw an expired row; only one create() call wins the reservation.
  let createCalls = 0;
  const store = {
    findById: async () => null,
    create: async row => {
      createCalls++;
      if (createCalls > 1) return null;
      return { ...row, reportId: null, save: async () => {} };
    },
  };
  const options = { key: 'fixture', store, pause: async () => {}, fetcher };
  const [first, second] = await Promise.all([scanQuetext(submission, options), scanQuetext(submission, options)]);
  const statuses = [first.status, second.status].sort();
  assert.deepEqual(statuses, ['clear', 'pending']);
  assert.equal(createCalls, 2);
  assert.equal(posts, 1);
});
