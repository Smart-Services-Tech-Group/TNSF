-- Verified Tamil Nadu Science Forum history milestones.
-- Source: Wikipedia "Tamil Nadu Science Forum" (public domain / CC BY-SA extract) and tnsf.co.in.
-- Safe to run repeatedly: rows are inserted only when no published entry with the same
-- year + title already exists in history_timeline.

INSERT INTO history_timeline (year, title, description, sort_order, status)
SELECT '1980',
       'Tamil Nadu Science Forum founded',
       'TNSF began in 1980 as a registered society started by a group of research scholars of the University of Madras. During the 1980s it functioned mainly as an organizer of popular science lectures.',
       1,
       'published'
WHERE NOT EXISTS (
  SELECT 1 FROM history_timeline WHERE year = '1980' AND title = 'Tamil Nadu Science Forum founded'
);

INSERT INTO history_timeline (year, title, description, sort_order, status)
SELECT '1987',
       'Thulir monthly children''s science magazine launched',
       'With the launch of Thulir, a monthly children''s science magazine in Tamil, TNSF moved into science communication among children.',
       2,
       'published'
WHERE NOT EXISTS (
  SELECT 1 FROM history_timeline WHERE year = '1987' AND title = 'Thulir monthly children''s science magazine launched'
);

INSERT INTO history_timeline (year, title, description, sort_order, status)
SELECT '1987–1991',
       'School science teacher mobilization',
       'TNSF mobilized school science teachers on a large scale and organized teacher re-orientation efforts to make science education more enjoyable.',
       3,
       'published'
WHERE NOT EXISTS (
  SELECT 1 FROM history_timeline WHERE year = '1987–1991' AND title = 'School science teacher mobilization'
);

INSERT INTO history_timeline (year, title, description, sort_order, status)
SELECT '1991',
       'Total Literacy Campaigns and Arivoli Iyakkam',
       'The start of the Total Literacy Campaigns in Tamil Nadu in 1991 was a turning point. TNSF''s intense involvement in Arivoli Iyakkam, the total literacy campaign, transformed it into a people''s movement working with the poorest sections of rural society.',
       4,
       'published'
WHERE NOT EXISTS (
  SELECT 1 FROM history_timeline WHERE year = '1991' AND title = 'Total Literacy Campaigns and Arivoli Iyakkam'
);

INSERT INTO history_timeline (year, title, description, sort_order, status)
SELECT '1993',
       'Anuvilirindu Aagayam Varai published',
       'TNSF''s Science Publications Unit published the essay collection Anuvilirindu Aagayam Varai, adjudged the Best popular science book in Tamil and later named as a textbook by two universities in the state for undergraduate Tamil technical communication studies.',
       5,
       'published'
WHERE NOT EXISTS (
  SELECT 1 FROM history_timeline WHERE year = '1993' AND title = 'Anuvilirindu Aagayam Varai published'
);

INSERT INTO history_timeline (year, title, description, sort_order, status)
SELECT 'Ongoing',
       'Science popularization, publications and field programs',
       'TNSF works in science communication, universal education, universal health care, women''s self-reliance, and environment education and sustainable development. Its periodicals include Thulir, Jantar Mantar, Vizhutu, Vigyana Siragu and Arivu Thandral; it also uses street theatre and collaborates with Tamil Nadu''s school system through the Magil Ganitam program.',
       6,
       'published'
WHERE NOT EXISTS (
  SELECT 1 FROM history_timeline WHERE year = 'Ongoing' AND title = 'Science popularization, publications and field programs'
);
