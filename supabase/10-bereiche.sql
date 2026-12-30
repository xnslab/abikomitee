alter table events add column if not exists aus text[] not null default '{}';
