-- 店铺管理 · Supabase 建表脚本
-- 用法：Supabase 控制台 → SQL Editor → 新建查询 → 粘贴全部 → Run
-- 说明：anon 角色开放读写（前端直接连库，无登录）。数据只在你自己的项目里。

create extension if not exists pgcrypto;

-- 商品
create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  code        text not null unique,
  price       numeric(12,2) not null default 0,
  stock       integer,                 -- 留空 = 不限库存
  note        text,
  created_at  timestamptz not null default now()
);

-- 单据
create table if not exists public.sales_orders (
  id                  uuid primary key default gen_random_uuid(),
  order_no            text not null unique,   -- 自己填的纯数字编号
  receiver            text not null,          -- 收货人
  total               numeric(12,2) not null default 0,
  item_count          integer not null default 0,
  created_by          text,                   -- 开单方公司名
  created_at          timestamptz not null default now(),  -- 保存时系统记录
  main_confirmed_by   text,
  main_confirmed_at   timestamptz,
  partner_confirmed_by text,
  partner_confirmed_at timestamptz
);

-- 单据明细
create table if not exists public.order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.sales_orders(id) on delete cascade,
  product_name  text not null,
  product_code  text,
  price         numeric(12,2) not null default 0,
  qty           integer not null default 1,
  subtotal      numeric(12,2) not null default 0
);

-- 聊天
create table if not exists public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  sender      text not null,           -- 只存公司名
  content     text not null,
  created_at  timestamptz not null default now()
);

create index if not exists idx_order_items_order on public.order_items(order_id);
create index if not exists idx_orders_created on public.sales_orders(created_at desc);
create index if not exists idx_chat_created on public.chat_messages(created_at desc);

-- 行级安全：anon 可读写（这是自托管这套方案的门槛取舍，前端用暗号做门）
alter table public.products      enable row level security;
alter table public.sales_orders  enable row level security;
alter table public.order_items   enable row level security;
alter table public.chat_messages enable row level security;

drop policy if exists anon_all_products on public.products;
create policy anon_all_products on public.products
  for all to anon, authenticated using (true) with check (true);

drop policy if exists anon_all_orders on public.sales_orders;
create policy anon_all_orders on public.sales_orders
  for all to anon, authenticated using (true) with check (true);

drop policy if exists anon_all_items on public.order_items;
create policy anon_all_items on public.order_items
  for all to anon, authenticated using (true) with check (true);

drop policy if exists anon_all_chat on public.chat_messages;
create policy anon_all_chat on public.chat_messages
  for all to anon, authenticated using (true) with check (true);
