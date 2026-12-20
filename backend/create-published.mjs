import { query, closeDatabase } from './src/db.js';

try {
  let issue = await query('SELECT id FROM issues WHERE volume=$1 AND issue_number=$2 AND year=$3 LIMIT 1',[1,1,2026]);
  if (!issue.rowCount) {
    issue = await query(`
      INSERT INTO issues(title,volume,issue_number,year,status,description)
      VALUES('Volume 1 Issue 1',1,1,2026,'published','Test issue')
      RETURNING id`);
    console.log('issue created');
  }
  const slug='read-article-test-published';
  const exists=await query('SELECT id FROM articles WHERE slug=$1',[slug]);
  if(!exists.rowCount){
    const created=await query(`
      INSERT INTO articles(title,slug,abstract,issue_id,status,published_at,full_text)
      VALUES($1,$2,$3,$4,'published',NOW(),$5) RETURNING id`,
      ['Read Article Test — Published',slug,'This is a published test article used to verify the read-article detail page works end to end.',issue.rows[0].id,'Full text of the published test article.']);
    await query('INSERT INTO article_authors(article_id,name,affiliation,position) VALUES($1,$2,$3,0)',[created.rows[0].id,'Test Author','Test Lab']);
    await query('INSERT INTO article_keywords(article_id,keyword,position) VALUES($1,$2,0),($1,$3,1) ON CONFLICT DO NOTHING',[created.rows[0].id,'test','read-article']);
    console.log('published article created:',slug);
  }else console.log('published article already exists:',slug);
} finally { await closeDatabase(); }
