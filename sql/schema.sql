-- Anchorline pilot storage: one JSON document table, reachable only through secret-checked functions.
create table if not exists public.al_docs(
  coll text not null, id text not null, data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key(coll,id));
create index if not exists al_docs_coll_idx on public.al_docs(coll,updated_at);
create table if not exists public.al_secret(value text not null);
alter table public.al_docs enable row level security;
alter table public.al_secret enable row level security;

create or replace function public.al_chk(s text) returns void language plpgsql security definer set search_path=public as $$
begin
  if s is null or s is distinct from (select value from public.al_secret limit 1) then raise exception 'denied'; end if;
end $$;

create or replace function public.al_put(s text,c text,i text,d jsonb) returns void language plpgsql security definer set search_path=public as $$
begin
  perform al_chk(s);
  insert into al_docs(coll,id,data,updated_at) values(c,i,d,now())
  on conflict(coll,id) do update set data=excluded.data,updated_at=now();
end $$;

create or replace function public.al_get(s text,c text,i text) returns jsonb language plpgsql security definer set search_path=public as $$
declare r jsonb;
begin
  perform al_chk(s);
  select data into r from al_docs where coll=c and id=i;
  return r;
end $$;

create or replace function public.al_list(s text,c text) returns jsonb language plpgsql security definer set search_path=public as $$
declare r jsonb;
begin
  perform al_chk(s);
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'data',data,'updated_at',updated_at) order by updated_at),'[]'::jsonb)
    into r from al_docs where coll=c;
  return r;
end $$;

revoke all on function public.al_chk(text) from public, anon, authenticated;
