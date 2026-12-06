-- Réinitialisation du mot de passe et invalidation des sessions après changement.
alter table users add column if not exists password_changed_at timestamptz;

create table if not exists password_resets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  token_hash  text not null unique,           -- SHA-256 du jeton : le jeton en clair n'est jamais stocké
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists password_resets_user_idx on password_resets (user_id);
alter table password_resets enable row level security;  -- aucun accès pour app_user / anon : service uniquement
revoke all on password_resets from public;
