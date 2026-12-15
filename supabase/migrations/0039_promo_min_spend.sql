-- A minimum spend per occasion on an offer code (#445, D126); {} means none
ALTER TABLE "promo_code" ADD COLUMN "min_spend" jsonb DEFAULT '{}'::jsonb NOT NULL;