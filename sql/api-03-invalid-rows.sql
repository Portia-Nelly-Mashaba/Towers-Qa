-- API-03: rows that break the rules the API should enforce.
-- Rules assumed (no spec): name is a non-empty trimmed string of at most 100 characters,
-- height_m is a whole number from 1 to 1000, status is 'active' or 'inactive'.
-- quote() shows the stored value as a SQL literal, so empty and blank text is visible.
SELECT id,
       quote(substr(name, 1, 20)) AS name_first_20_chars,
       length(name)               AS name_length,
       quote(height_m)            AS height_m,
       typeof(height_m)           AS height_type,
       quote(status)              AS status
FROM towers
WHERE typeof(height_m) <> 'integer'
   OR height_m NOT BETWEEN 1 AND 1000
   OR trim(name) = ''
   OR length(name) > 100
   OR status NOT IN ('active', 'inactive')
ORDER BY id;

-- Bad heights also break a corrected tallCount. SQLite sorts every TEXT value above every
-- number, so text heights pass "height_m > 100" alongside the real tall towers.
SELECT id, quote(height_m) AS height_m, typeof(height_m) AS height_type
FROM towers
WHERE height_m > 100
ORDER BY id;
