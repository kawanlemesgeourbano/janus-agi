-- Schema SQL para ativar o sistema de Chamados entre Setores ("Chamar") no Supabase do Janus
-- Execute no SQL Editor do projeto Supabase quando o banco de dados e autenticação estiverem ativos.

-- 1. Diretório de usuários e setores (usado tanto para resolução de setor quanto para lista de destinatários elegíveis)
create table if not exists public.user_sectors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  email text unique not null,
  display_name text not null,
  sector text not null check (sector in ('producao', 'controle-qualidade', 'atendimento-externo', 'gerencia')),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_sectors_sector on public.user_sectors (sector);
create index if not exists idx_user_sectors_display_name on public.user_sectors (lower(display_name));

alter table public.user_sectors enable row level security;

create policy "Usuários autenticados podem consultar diretório de setores"
  on public.user_sectors for select
  to authenticated
  using (true);

create policy "Usuário autenticado pode sincronizar seu próprio perfil"
  on public.user_sectors for insert
  to authenticated
  with check (auth.uid() = user_id or lower(auth.jwt() ->> 'email') = lower(email));

create policy "Usuário autenticado pode atualizar seu próprio perfil"
  on public.user_sectors for update
  to authenticated
  using (auth.uid() = user_id or lower(auth.jwt() ->> 'email') = lower(email));

-- 2. Tabela de chamados em tempo real entre setores
create table if not exists public.team_calls (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid references auth.users(id) on delete set null,
  caller_name text not null,
  caller_email text not null,
  caller_sector text not null,
  recipient_id uuid references auth.users(id) on delete set null,
  recipient_name text not null,
  recipient_email text not null,
  recipient_sector text not null,
  category_id text not null default 'ajuda-projeto',
  category_label text not null default 'Ajuda / Auxílio com projeto',
  project_name text not null default '',
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'busy')),
  created_at timestamptz not null default now(),
  responded_at timestamptz
);

create index if not exists idx_team_calls_recipient_email on public.team_calls (lower(recipient_email), created_at desc);
create index if not exists idx_team_calls_caller_id on public.team_calls (caller_id, created_at desc);

alter table public.team_calls enable row level security;

create policy "Usuários autenticados podem registrar chamados"
  on public.team_calls for insert
  to authenticated
  with check (auth.uid() = caller_id or lower(auth.jwt() ->> 'email') = lower(caller_email));

create policy "Remetente e destinatário visualizam seus chamados"
  on public.team_calls for select
  to authenticated
  using (
    auth.uid() = caller_id
    or auth.uid() = recipient_id
    or lower(auth.jwt() ->> 'email') = lower(caller_email)
    or lower(auth.jwt() ->> 'email') = lower(recipient_email)
  );

create policy "Destinatário pode confirmar ou marcar ocupado"
  on public.team_calls for update
  to authenticated
  using (
    auth.uid() = recipient_id
    or lower(auth.jwt() ->> 'email') = lower(recipient_email)
  );

-- 3. Publicação Realtime para entrega instantânea no PC do destinatário
alter publication supabase_realtime add table public.team_calls;
