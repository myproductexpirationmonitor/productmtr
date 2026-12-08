create table if not exists public.inventory_products (
    owner_id uuid not null references auth.users(id) on delete cascade,
    id text not null,
    name text not null,
    category text not null default '',
    quantity numeric not null default 0,
    expiry_date date not null,
    image text,
    photo_source text,
    product_code text,
    is_demo boolean not null default false,
    created_at timestamptz not null default now(),
    primary key (owner_id, id)
);

alter table public.inventory_products enable row level security;
grant select, insert, update, delete on public.inventory_products to authenticated;

drop policy if exists "Users can manage their own inventory" on public.inventory_products;
create policy "Users can manage their own inventory"
on public.inventory_products
for all
to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);
