-- API-06: GET /api/towers/summary reports tallCount equal to the total number of towers.

-- Each tower, and whether it is taller than 100 m (1 = yes, 0 = no).
SELECT id, name, height_m, height_m > 100 AS taller_than_100m
FROM towers
ORDER BY id;

-- The correct count next to the expression server.js uses.
-- SUM adds up the 1s. COUNT counts every row where the comparison is not NULL, and a
-- comparison returns 0 or 1, never NULL, so COUNT returns the number of rows.
SELECT COUNT(*)              AS total_towers,
       SUM(height_m > 100)   AS taller_than_100m,
       COUNT(height_m > 100) AS api_tallCount_expression
FROM towers;
