-- CAST OUTFIT. Суммы LAVE — BIGINT в миллилавах (1 LAVE = 1000).
CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id serial PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  brand text NOT NULL,
  category text NOT NULL,
  rarity text NOT NULL,
  base_value bigint NOT NULL CHECK (base_value > 0),
  income bigint NOT NULL CHECK (income >= 0),
  art jsonb NOT NULL,
  image_url text,
  enabled boolean NOT NULL DEFAULT true,
  shop_only boolean NOT NULL DEFAULT false
);
ALTER TABLE items ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT 'unisex';
ALTER TABLE items ADD COLUMN IF NOT EXISTS asset_status text NOT NULL DEFAULT 'pending';

CREATE TABLE IF NOT EXISTS cases (
  id serial PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  theme text NOT NULL,
  description text NOT NULL DEFAULT '',
  price bigint NOT NULL CHECK (price > 0),
  design jsonb NOT NULL,
  rarity_weights jsonb NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  sort int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS case_items (
  case_id int NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  item_id int NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  weight int NOT NULL DEFAULT 100 CHECK (weight > 0),
  PRIMARY KEY (case_id, item_id)
);

CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  tg_id bigint UNIQUE NOT NULL,
  tg_username text,
  tg_name text,
  nickname text,
  character jsonb,
  xp int NOT NULL DEFAULT 0,
  balance bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),
  income_rate bigint NOT NULL DEFAULT 0,
  collection_value bigint NOT NULL DEFAULT 0,
  items_count int NOT NULL DEFAULT 0,
  legendary_count int NOT NULL DEFAULT 0,
  cases_opened int NOT NULL DEFAULT 0,
  paid_cases_opened int NOT NULL DEFAULT 0,
  free_cases int NOT NULL DEFAULT 0,
  active_outfit_id int,
  last_accrual timestamptz NOT NULL DEFAULT now(),
  bonus_claimed_at timestamptz,
  referral_code text UNIQUE NOT NULL,
  pending_ref text,
  ip_hash text,
  banned boolean NOT NULL DEFAULT false,
  ban_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_nickname_uq ON users (lower(nickname));
CREATE INDEX IF NOT EXISTS users_income_idx ON users (income_rate DESC, id) WHERE character IS NOT NULL AND NOT banned;
CREATE INDEX IF NOT EXISTS users_value_idx ON users (collection_value DESC, id) WHERE character IS NOT NULL AND NOT banned;
CREATE INDEX IF NOT EXISTS users_legendary_idx ON users (legendary_count DESC, id) WHERE character IS NOT NULL AND NOT banned;
CREATE INDEX IF NOT EXISTS users_xp_idx ON users (xp DESC, id) WHERE character IS NOT NULL AND NOT banned;

CREATE TABLE IF NOT EXISTS user_items (
  id bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id int NOT NULL REFERENCES items(id),
  source text NOT NULL,
  source_label text NOT NULL,
  case_id int,
  bound boolean NOT NULL DEFAULT false,
  obtained_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_items_user_idx ON user_items (user_id);
CREATE INDEX IF NOT EXISTS user_items_item_idx ON user_items (item_id);

CREATE TABLE IF NOT EXISTS outfits (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  slots jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS outfits_user_idx ON outfits (user_id);

CREATE TABLE IF NOT EXISTS transactions (
  id bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  amount bigint NOT NULL,
  balance_after bigint NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transactions_user_idx ON transactions (user_id, id DESC);

CREATE TABLE IF NOT EXISTS openings (
  id bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_id int NOT NULL REFERENCES cases(id),
  item_id int NOT NULL REFERENCES items(id),
  user_item_id bigint NOT NULL,
  price bigint NOT NULL,
  free boolean NOT NULL,
  is_new boolean NOT NULL,
  roll int NOT NULL,
  total_weight int NOT NULL,
  request_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, request_id)
);

CREATE TABLE IF NOT EXISTS upgrades (
  id bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  input_item_id int NOT NULL,
  target_item_id int NOT NULL,
  stake bigint NOT NULL,
  chance int NOT NULL,
  roll int NOT NULL,
  success boolean NOT NULL,
  new_user_item_id bigint,
  refund bigint NOT NULL DEFAULT 0,
  request_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, request_id)
);

CREATE TABLE IF NOT EXISTS referrals (
  id serial PRIMARY KEY,
  referrer_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referee_id int UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  reason text,
  reward bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  rewarded_at timestamptz,
  CHECK (referrer_id <> referee_id)
);
CREATE INDEX IF NOT EXISTS referrals_referrer_idx ON referrals (referrer_id);

CREATE TABLE IF NOT EXISTS products (
  id serial PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  stars int NOT NULL CHECK (stars > 0),
  item_id int NOT NULL REFERENCES items(id),
  enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS payments (
  id text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id int NOT NULL REFERENCES products(id),
  stars int NOT NULL,
  mode text NOT NULL,
  status text NOT NULL DEFAULT 'created',
  charge_id text UNIQUE,
  user_item_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS payments_user_idx ON payments (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id serial PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  type text NOT NULL CHECK (type IN ('income_multiplier', 'gift')),
  multiplier_pct int NOT NULL DEFAULT 100 CHECK (multiplier_pct BETWEEN 100 AND 1000),
  reward bigint NOT NULL DEFAULT 0 CHECK (reward >= 0),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS event_claims (
  event_id int NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS admin_log (
  id bigserial PRIMARY KEY,
  action text NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
