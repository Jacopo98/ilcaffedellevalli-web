-- Esegui una sola volta dopo supplier-invoices-migration.sql.
-- Nuove classificazioni gestionali: restano vuote per le fatture gia presenti.

alter table public.supplier_invoices
  add column if not exists payment_type text,
  add column if not exists is_attention boolean not null default false;

alter table public.supplier_invoices
  drop constraint if exists supplier_invoices_payment_type_check;

alter table public.supplier_invoices
  add constraint supplier_invoices_payment_type_check
  check (payment_type is null or payment_type in ('bank_transfer', 'credit_card', 'cash', 'riba', 'direct_debit'));

create index if not exists supplier_invoices_payment_type_idx
  on public.supplier_invoices (payment_type, issue_date desc);

create index if not exists supplier_invoices_attention_idx
  on public.supplier_invoices (issue_date desc)
  where is_attention;

comment on column public.supplier_invoices.payment_type is
  'Classificazione gestionale del pagamento, inserita manualmente; NULL se non specificata.';

comment on column public.supplier_invoices.is_attention is
  'Indica che la fattura richiede attenzione nell archivio.';
