-- Synthetic library titles for Target A lab (idempotent). Not live pupil data.

INSERT INTO library_titles (id, title, author, category, subject)
SELECT 'a1b2c3d4-e5f6-4789-8abc-000000000001'::uuid, 'Things Fall Apart', 'Chinua Achebe', 'Fiction', 'English'
WHERE NOT EXISTS (SELECT 1 FROM library_titles WHERE title = 'Things Fall Apart');

INSERT INTO library_titles (id, title, author, category, subject)
SELECT 'a1b2c3d4-e5f6-4789-8abc-000000000002'::uuid, 'New Oxford Secondary English', 'Oxford', 'Textbook', 'English'
WHERE NOT EXISTS (SELECT 1 FROM library_titles WHERE title = 'New Oxford Secondary English');

INSERT INTO library_titles (id, title, author, category, subject)
SELECT 'a1b2c3d4-e5f6-4789-8abc-000000000003'::uuid, 'New General Mathematics', 'M. F. Macrae', 'Textbook', 'Mathematics'
WHERE NOT EXISTS (SELECT 1 FROM library_titles WHERE title = 'New General Mathematics');

INSERT INTO library_titles (id, title, author, category, subject)
SELECT 'a1b2c3d4-e5f6-4789-8abc-000000000004'::uuid, 'Integrated Science for JSS', 'Learn Africa', 'Textbook', 'Science'
WHERE NOT EXISTS (SELECT 1 FROM library_titles WHERE title = 'Integrated Science for JSS');
