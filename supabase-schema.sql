-- Supabase 云同步数据库表
-- 1. 在 Supabase 控制台创建项目
-- 2. Authentication -> Providers -> Email 开启 Email 登录；建议关闭 Confirm email
-- 3. SQL Editor 中执行本文件
-- 4. 将 Project URL 和 anon public key 填入 supabase-config.js

create table if not exists public.review_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.review_progress enable row level security;

drop policy if exists "review_progress_select_own" on public.review_progress;
create policy "review_progress_select_own"
on public.review_progress for select
using (auth.uid() = user_id);

drop policy if exists "review_progress_insert_own" on public.review_progress;
create policy "review_progress_insert_own"
on public.review_progress for insert
with check (auth.uid() = user_id);

drop policy if exists "review_progress_update_own" on public.review_progress;
create policy "review_progress_update_own"
on public.review_progress for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
