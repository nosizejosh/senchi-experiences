-- #1318, D486: a ninth kind for the atlas, so a hotel or guest house a scout finds has one that fits. One added by hand under the same key or name is left as it is
INSERT INTO "atlas_category" ("key", "name", "position") VALUES ('stay', 'Places to stay', 9) ON CONFLICT DO NOTHING;
