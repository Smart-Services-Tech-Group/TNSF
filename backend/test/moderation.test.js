import test from 'node:test';
import assert from 'node:assert/strict';
import {createFilter, moderateFields} from '../src/moderation.js';
const filter = createFilter('customword');
test('English case insensitive removal',()=>assert.deepEqual(filter('Hello FUCK world'),{text:'Hello world',removed:1}));
test('Tamil and Tanglish',()=>assert.equal(filter('வணக்கம் புண்டை pundai friend').removed,2));
test('Preserves scientific words and substrings',()=>assert.equal(filter('class assessment assistant').removed,0));
test('Custom words and zero width evasion',()=>assert.equal(filter('customword f\u200Buck').removed,2));
test('Clean text unchanged',()=>assert.equal(filter('Science  is great').text,'Science  is great'));
test('Middleware cleans only selected fields',()=>{const req={body:{body:'hello shit world',password:'shit'}};const res={json:x=>x};let called=false;moderateFields(['body'])(req,res,()=>called=true);assert.equal(called,true);assert.equal(req.body.body,'hello world');assert.equal(req.body.password,'shit');assert.equal(res.json({ok:true}).moderation.removed,1);});
test('Empty offensive body rejected',()=>{const res={status:n=>{assert.equal(n,400);return res;},json:x=>assert.ok(x.error)};moderateFields(['body'])({body:{body:'shit'}},res,()=>assert.fail('must reject'));});
test('uploaded dictionary handles words and phrases from all three lists', () => {
  for (const word of ['zoophilia', 'வெறியன்', 'yaarum virumba matanga']) {
    assert.equal(filter('start ' + word + ' end').text, 'start end');
  }
});
test('scientific unit symbols L and W are allowed as whole words', () => {
  assert.deepEqual(filter('The vessel holds 2 L of water.'), { text: 'The vessel holds 2 L of water.', removed: 0 });
  assert.deepEqual(filter('The lamp draws 60 W of power.'), { text: 'The lamp draws 60 W of power.', removed: 0 });
  assert.equal(filter('Hello FUCK world').removed, 1);
});
