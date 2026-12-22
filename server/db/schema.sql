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

-- Товары Stars: вещь, подписка пасса или пачка LAVE.
ALTER TABLE products ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'item' CHECK (kind IN ('item','subscription','lave'));
ALTER TABLE products ADD COLUMN IF NOT EXISTS tier text CHECK (tier IN ('silver','gold'));
ALTER TABLE products ADD COLUMN IF NOT EXISTS lave bigint NOT NULL DEFAULT 0 CHECK (lave >= 0);
ALTER TABLE products ALTER COLUMN item_id DROP NOT NULL;
INSERT INTO products (slug, title, description, stars, item_id, kind, tier)
  SELECT 'pass-silver', 'Outfit Pass · Серебро', 'Подписка: подарки пасса ×3', 15, NULL, 'subscription', 'silver'
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE slug = 'pass-silver');
INSERT INTO products (slug, title, description, stars, item_id, kind, tier)
  SELECT 'pass-gold', 'Outfit Pass · Золото', 'Подписка: подарки пасса ×10', 150, NULL, 'subscription', 'gold'
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE slug = 'pass-gold');
INSERT INTO products (slug, title, description, stars, item_id, kind, lave)
  SELECT 'lave-1k', '1 000 LAVE', 'Пачка LAVE за Stars', 10, NULL, 'lave', 1000000
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE slug = 'lave-1k');
INSERT INTO products (slug, title, description, stars, item_id, kind, lave)
  SELECT 'lave-10k', '10 000 LAVE', 'Пачка LAVE за Stars', 100, NULL, 'lave', 10000000
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE slug = 'lave-10k');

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

-- PvP rooms. Staked items remain in inventory but are locked by active room rows.
CREATE TABLE IF NOT EXISTS pvp_rooms (
  id bigserial PRIMARY KEY,
  mode text NOT NULL CHECK (mode IN ('dice','clicker')),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','playing','finished','cancelled')),
  creator_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opponent_id int REFERENCES users(id) ON DELETE CASCADE,
  creator_item_id bigint NOT NULL REFERENCES user_items(id),
  opponent_item_id bigint REFERENCES user_items(id),
  creator_roll int,
  opponent_roll int,
  creator_clicks int NOT NULL DEFAULT 0,
  opponent_clicks int NOT NULL DEFAULT 0,
  started_at timestamptz,
  ends_at timestamptz,
  winner_id int REFERENCES users(id),
  rounds int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS pvp_rooms_waiting_idx ON pvp_rooms(mode, created_at) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS pvp_rooms_players_idx ON pvp_rooms(creator_id, opponent_id, status);


-- One paid rating per voter and outfit. Rewards are transferred to the outfit owner.
CREATE TABLE IF NOT EXISTS outfit_ratings (
  id bigserial PRIMARY KEY,
  outfit_id int NOT NULL REFERENCES outfits(id) ON DELETE CASCADE,
  owner_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  voter_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount bigint NOT NULL DEFAULT 10000 CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(outfit_id, voter_id),
  CHECK(owner_id <> voter_id)
);
CREATE INDEX IF NOT EXISTS outfit_ratings_owner_idx ON outfit_ratings(owner_id, created_at DESC);

-- One daily wheel spin per user, according to PostgreSQL server date.
CREATE TABLE IF NOT EXISTS daily_wheel_spins (
  id bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  spin_date date NOT NULL DEFAULT CURRENT_DATE,
  prize bigint NOT NULL DEFAULT 0 CHECK (prize >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, spin_date)
);

-- Free Outfit Pass rewards: one claim per player and level.
CREATE TABLE IF NOT EXISTS pass_claims (
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track text NOT NULL DEFAULT 'free' CHECK(track IN ('free','silver','gold')),
  level int NOT NULL CHECK(level BETWEEN 1 AND 10),
  reward bigint NOT NULL DEFAULT 0 CHECK(reward >= 0),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, track, level)
);
-- Миграция существующих баз: клеймы старого пасса попадают в бесплатный трек.
ALTER TABLE pass_claims ADD COLUMN IF NOT EXISTS track text NOT NULL DEFAULT 'free';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='pass_claims_pkey' AND pg_get_constraintdef(oid) = 'PRIMARY KEY (user_id, level)') THEN
    ALTER TABLE pass_claims DROP CONSTRAINT pass_claims_pkey;
    ALTER TABLE pass_claims ADD PRIMARY KEY (user_id, track, level);
  END IF;
END $$;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pass_tier text NOT NULL DEFAULT 'free' CHECK (pass_tier IN ('free','silver','gold'));

-- Комнаты мини-игр на 2–6 игроков (кости и таппер). Старые pvp_rooms остаются как история.
CREATE TABLE IF NOT EXISTS game_rooms (
  id bigserial PRIMARY KEY,
  game text NOT NULL CHECK (game IN ('dice','tapper')),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','playing','finished','cancelled')),
  max_players int NOT NULL DEFAULT 6 CHECK (max_players BETWEEN 2 AND 6),
  stake bigint NOT NULL DEFAULT 0 CHECK (stake >= 0),
  duration_sec int CHECK (duration_sec IN (15,30,60)),
  target int,
  creator_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  round int NOT NULL DEFAULT 1,
  winner_id int REFERENCES users(id),
  started_at timestamptz,
  ends_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS game_room_players (
  room_id bigint NOT NULL REFERENCES game_rooms(id) ON DELETE CASCADE,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_item_id bigint NOT NULL REFERENCES user_items(id),
  seat int NOT NULL,
  stake bigint NOT NULL DEFAULT 0 CHECK (stake >= 0),
  active boolean NOT NULL DEFAULT true,
  roll int,
  clicks int NOT NULL DEFAULT 0,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS game_room_players_item_idx ON game_room_players(user_item_id);

-- Колесо фортуны: одна попытка раз в 12 часов (замена daily_wheel_spins).
CREATE TABLE IF NOT EXISTS wheel_spins (
  id bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prize bigint NOT NULL DEFAULT 0 CHECK (prize >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wheel_spins_user_idx ON wheel_spins (user_id, created_at DESC);

-- Посты и новости для ленты на главной. Публикует админ.
CREATE TABLE IF NOT EXISTS posts (
  id serial PRIMARY KEY,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 4000),
  image_url text,
  published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS posts_created_idx ON posts (created_at DESC) WHERE published;

