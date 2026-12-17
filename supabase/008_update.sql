-- Bud-J v6 : mise à jour complète de la base. Contient 005, 006, 007 (idempotentes) puis les nouveautés.
-- À exécuter une fois dans Supabase > SQL Editor, même si 005 ou 006 ont déjà été exécutées (sans danger).
-- Corrige notamment « Could not find the 'account_kind' column of 'assets' in the schema cache ».

-- Bud-J : catégories modifiables, horizon des objectifs, hiérarchie du patrimoine. Sans danger si relancé.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null check (kind in ('expense', 'income', 'transfer_commun', 'transfer_interne')),
  color text not null default '#9AA0A6',
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.categories enable row level security;
revoke all on public.categories from anon;
grant select, insert, update, delete on public.categories to authenticated;
drop policy if exists categories_all on public.categories;
-- Catégories communes aux deux utilisateurs.
create policy categories_all on public.categories for all to authenticated using (true) with check (true);

alter table public.pots add column if not exists target_date date;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'assets' and column_name = 'account_kind') then
    alter table public.assets add column account_kind text not null default 'Investissement'
      check (account_kind in ('Courant', 'Épargne', 'Investissement'));
    update public.assets set account_kind = case asset_type
      when 'Compte courant' then 'Courant' when 'Livret' then 'Épargne' when 'Fonds euros' then 'Épargne'
      else 'Investissement' end;
  end if;
end $$;

-- Renommer / supprimer une catégorie met à jour les opérations des deux utilisateurs (catégories communes).
create or replace function public.rename_category(p_old text, p_new text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if p_new is null or btrim(p_new) = '' then raise exception 'Nom vide'; end if;
  if exists (select 1 from categories where name = p_old and kind in ('transfer_commun', 'transfer_interne')) then
    raise exception 'Catégorie protégée';
  end if;
  if exists (select 1 from categories where name = p_new) then raise exception 'Ce nom existe déjà'; end if;
  update categories set name = p_new where name = p_old;
  update transactions set category = p_new where category = p_old;
  update rules set category = p_new where category = p_old;
end $$;

create or replace function public.delete_category(p_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if exists (select 1 from categories where name = p_name and kind in ('transfer_commun', 'transfer_interne')) then
    raise exception 'Catégorie protégée';
  end if;
  update transactions set category = null, cat_source = null where category = p_name;
  delete from rules where category = p_name;
  delete from categories where name = p_name;
end $$;

revoke execute on function public.rename_category(text, text) from public, anon;
revoke execute on function public.delete_category(text) from public, anon;
grant execute on function public.rename_category(text, text) to authenticated;
grant execute on function public.delete_category(text) to authenticated;

-- ===== 006 : couleur des pots, sous-objectifs =====
-- Bud-J : couleur des pots, versements vers le sous-objectif à l'échéance la plus proche. Sans danger si relancé.

alter table public.pots add column if not exists color text;

-- Sous-objectif d'un pot qui reçoit par défaut les versements : échéance la plus proche (>= p_date)
-- et objectif non atteint à cette date.
create or replace function public.pick_subgoal(p_pot uuid, p_date date)
returns uuid language sql stable security invoker set search_path = public as $$
  select k.id from pots k
  where k.parent_id = p_pot and k.target_date is not null and k.target_date >= p_date
    and (k.target is null
         or coalesce((select sum(e.amount) from pot_entries e where e.pot_id = k.id and e.date <= p_date), 0) < k.target)
  order by k.target_date, k.created_at
  limit 1
$$;

-- Clôture d'un mois : comme avant, mais la part d'un pot va au sous-objectif choisi par pick_subgoal (sinon au pot).
create or replace function public.close_pot_month(p_month text, p_surplus numeric, p_pcts jsonb)
returns void language plpgsql security invoker set search_path = public as $$
declare
  me uuid := auth.uid();
  rest_id uuid; deficit_id uuid; dest uuid;
  d date; allocated numeric := 0; amt numeric; r record; pct_sum numeric;
begin
  if p_month !~ '^\d{4}-\d{2}$' then raise exception 'Mois invalide'; end if;
  select id into rest_id from pots where owner_id = me and role = 'rest';
  select id into deficit_id from pots where owner_id = me and role = 'deficit';
  if rest_id is null or deficit_id is null then raise exception 'Les pots Reste et Imprévu sont requis'; end if;
  select coalesce(sum(v.value::numeric), 0) into pct_sum from jsonb_each_text(p_pcts) v;
  if pct_sum > 100.0001 then raise exception 'Les pourcentages dépassent 100 pour cent'; end if;

  d := ((p_month || '-01')::date + interval '1 month' - interval '1 day')::date;
  delete from pot_entries where owner_id = me and kind = 'alloc' and month = p_month;

  if p_surplus < 0 then
    insert into pot_entries (pot_id, date, kind, amount, month, note)
    values (deficit_id, d, 'alloc', round(p_surplus, 2), p_month, 'Déficit du mois');
  elsif p_surplus > 0 then
    for r in select id from pots where owner_id = me and parent_id is null and role is distinct from 'rest' loop
      amt := round(p_surplus * coalesce((p_pcts ->> (r.id::text))::numeric, 0) / 100, 2);
      if amt <> 0 then
        dest := coalesce(public.pick_subgoal(r.id, d), r.id);
        insert into pot_entries (pot_id, date, kind, amount, month) values (dest, d, 'alloc', amt, p_month);
        allocated := allocated + amt;
      end if;
    end loop;
    amt := round(p_surplus - allocated, 2);
    if amt <> 0 then
      dest := coalesce(public.pick_subgoal(rest_id, d), rest_id);
      insert into pot_entries (pot_id, date, kind, amount, month, note) values (dest, d, 'alloc', amt, p_month, 'Reste');
    end if;
  end if;

  insert into pot_months (owner_id, month, pcts, surplus, closed, closed_at)
  values (me, p_month, p_pcts, round(p_surplus, 2), true, now())
  on conflict (owner_id, month)
  do update set pcts = excluded.pcts, surplus = excluded.surplus, closed = true, closed_at = now();
end $$;

revoke execute on function public.pick_subgoal(uuid, date) from public, anon;
revoke execute on function public.close_pot_month(text, numeric, jsonb) from public, anon;
grant execute on function public.pick_subgoal(uuid, date) to authenticated;
grant execute on function public.close_pot_month(text, numeric, jsonb) to authenticated;

-- ===== Nouveautés v5 : commentaire d'opération, emoji des sous-objectifs =====
alter table public.transactions add column if not exists comment text;
alter table public.pots add column if not exists emoji text;

-- Recharge le cache du schéma de l'API (évite l'erreur « schema cache »).

-- ===== Nouveautés v6 : comptes (enveloppe, type de compte) et groupes de catégories =====
alter table public.accounts add column if not exists envelope text;
alter table public.accounts add column if not exists account_kind text not null default 'Courant'
  check (account_kind in ('Courant', 'Épargne', 'Investissement'));
update public.accounts set envelope = 'Compte courant' where envelope is null;

create table if not exists public.category_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  color text not null default '#9AA0A6',
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.category_groups enable row level security;
revoke all on public.category_groups from anon;
grant select, insert, update, delete on public.category_groups to authenticated;
drop policy if exists category_groups_all on public.category_groups;
create policy category_groups_all on public.category_groups for all to authenticated using (true) with check (true);

alter table public.categories add column if not exists group_id uuid references public.category_groups(id) on delete set null;

-- Groupes par défaut (une seule fois, tant qu'aucun groupe n'existe).
do $$
declare gid uuid;
begin
  if exists (select 1 from public.categories) and not exists (select 1 from public.category_groups) then
    insert into public.category_groups (name, color, sort) values
      ('Revenus', '#7FCBA5', 0), ('Autre', '#B7BEC7', 1), ('Loyer', '#F4B183', 2),
      ('Vie quotidienne', '#8DB4EA', 3), ('Pots', '#EDA3C8', 4);
    update public.categories set group_id = (select id from public.category_groups where name = 'Revenus') where name in ('Salaire', 'Autre revenu');
    update public.categories set group_id = (select id from public.category_groups where name = 'Autre') where name in ('Transport', 'Médical', 'Retrait');
    update public.categories set group_id = (select id from public.category_groups where name = 'Loyer') where name = 'Loyer';
    update public.categories set group_id = (select id from public.category_groups where name = 'Vie quotidienne') where name = 'Vir. compte commun';
    update public.categories set group_id = (select id from public.category_groups where name = 'Pots') where name = 'Placement';
  end if;
end $$;

-- ===== Nouveautés v10 : catégorie liée à un pot, doublons confirmés =====
-- Lien catégorie -> pot : propre à chaque utilisateur (les pots sont personnels, les catégories communes).
create table if not exists public.category_pots (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  pot_id uuid not null references public.pots(id) on delete cascade,
  primary key (owner_id, category_id)
);
alter table public.category_pots enable row level security;
revoke all on public.category_pots from anon;
grant select, insert, update, delete on public.category_pots to authenticated;
drop policy if exists category_pots_own on public.category_pots;
create policy category_pots_own on public.category_pots for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- auto = imputation au pot créée par le lien catégorie -> pot (retirée si la catégorie change).
alter table public.pot_entries add column if not exists auto boolean not null default false;
-- dup_ok = doublon potentiel vérifié et confirmé comme légitime.
alter table public.transactions add column if not exists dup_ok boolean not null default false;

-- Une opération perso rangée dans une catégorie liée à un pot est payée par ce pot (dépense : -montant ; remboursement : +montant).
create or replace function public.tx_default_pot() returns trigger
language plpgsql security invoker set search_path = public as $$
declare me uuid := auth.uid(); pid uuid; is_shared boolean;
begin
  if me is null then return new; end if;
  if tg_op = 'UPDATE' then
    if new.category is not distinct from old.category and new.amount = old.amount and new.date = old.date and new.account_id = old.account_id then
      return new;
    end if;
    delete from pot_entries where owner_id = me and transaction_id = new.id and kind = 'spend' and auto;
  end if;
  if new.category is null or new.amount = 0 then return new; end if;
  select cp.pot_id into pid from category_pots cp join categories c on c.id = cp.category_id
    where cp.owner_id = me and c.name = new.category;
  if pid is null then return new; end if;
  select a.shared into is_shared from accounts a where a.id = new.account_id;
  if coalesce(is_shared, true) then return new; end if;
  if exists (select 1 from pot_entries where transaction_id = new.id and kind = 'spend') then return new; end if;
  insert into pot_entries (pot_id, date, kind, amount, transaction_id, note, auto)
  values (pid, new.date, 'spend', new.amount, new.id, new.label, true);
  return new;
end $$;

drop trigger if exists tx_default_pot_trg on public.transactions;
create trigger tx_default_pot_trg after insert or update of category, amount, date, account_id on public.transactions
  for each row execute function public.tx_default_pot();

-- ===== v11 : règles de catégorisation communes, numéro de compte d'import =====
-- Les règles sont partagées (comme les catégories) : chacun voit et applique les règles de l'autre.
drop policy if exists rules_all on public.rules;
create policy rules_all on public.rules for all to authenticated using (true) with check (true);
-- Numéro de compte lu dans les fichiers bancaires : détecte un import dans le mauvais compte.
alter table public.accounts add column if not exists import_ref text;

-- ===== v12 : fiche et analyse du patrimoine =====
-- Données Yahoo (résumé du fonds) mises en cache à chaque « Actualiser les cours » : aucun appel à l'ouverture des écrans.
create table if not exists public.asset_info (
  asset_id uuid primary key references public.assets(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fetched_at timestamptz not null default now(),
  info jsonb not null
);
alter table public.asset_info enable row level security;
revoke all on public.asset_info from anon;
grant select, insert, update, delete on public.asset_info to authenticated;
drop policy if exists asset_info_own on public.asset_info;
create policy asset_info_own on public.asset_info for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Exposition géographique saisie par actif : { "États-Unis": 70, "Europe hors France": 15, ... } (en %).
alter table public.assets add column if not exists geo jsonb;

-- Allocation cible par classe d'actifs (en %), propre à chaque utilisateur.
create table if not exists public.allocation_targets (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  class text not null,
  pct numeric(5,2) not null check (pct >= 0 and pct <= 100),
  primary key (owner_id, class)
);
alter table public.allocation_targets enable row level security;
revoke all on public.allocation_targets from anon;
grant select, insert, update, delete on public.allocation_targets to authenticated;
drop policy if exists allocation_targets_own on public.allocation_targets;
create policy allocation_targets_own on public.allocation_targets for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Recharge le cache du schéma de l'API.
notify pgrst, 'reload schema';
