-- Meeqat distances as great-circle (straight-line) distances from the Kaaba
-- (21.4225, 39.8262), computed with the haversine formula from each point's own
-- lat/lng in this table and rounded to the nearest km. The earlier values mixed
-- road figures with estimates.

UPDATE meeqat_point SET distance = '~334 km', distance_ar = 'نحو 334 كم' WHERE id = 'dhul-hulayfah';
UPDATE meeqat_point SET distance = '~159 km', distance_ar = 'نحو 159 كم' WHERE id = 'al-juhfah';
UPDATE meeqat_point SET distance = '~67 km',  distance_ar = 'نحو 67 كم'  WHERE id = 'qarn-al-manazil';
UPDATE meeqat_point SET distance = '~101 km', distance_ar = 'نحو 101 كم' WHERE id = 'yalamlam';
UPDATE meeqat_point SET distance = '~84 km',  distance_ar = 'نحو 84 كم'  WHERE id = 'dhat-irq';
