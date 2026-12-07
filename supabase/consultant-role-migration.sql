-- Esegui una sola volta dopo tutte le migrazioni gestionali già installate.
-- Aggiunge il ruolo consulente con accesso esclusivamente in lettura ai dati gestionali.

alter type public.app_role add value if not exists 'consultant';

create or replace function private.is_consultant()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role::text = 'consultant'
  );
$$;
revoke all on function private.is_consultant() from public;
grant execute on function private.is_consultant() to authenticated;

-- Policy SELECT isolate: non concedono INSERT, UPDATE o DELETE.
drop policy if exists "Consultants read menu categories" on public.menu_categories;
create policy "Consultants read menu categories" on public.menu_categories for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read menu items" on public.menu_items;
create policy "Consultants read menu items" on public.menu_items for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read employees" on public.employees;
create policy "Consultants read employees" on public.employees for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read work shifts" on public.work_shifts;
create policy "Consultants read work shifts" on public.work_shifts for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read shift requests" on public.shift_change_requests;
create policy "Consultants read shift requests" on public.shift_change_requests for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read expense categories" on public.expense_categories;
create policy "Consultants read expense categories" on public.expense_categories for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read expenses" on public.expenses;
create policy "Consultants read expenses" on public.expenses for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read recurring plans" on public.recurring_cost_plans;
create policy "Consultants read recurring plans" on public.recurring_cost_plans for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read cost plan months" on public.cost_plan_months;
create policy "Consultants read cost plan months" on public.cost_plan_months for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read daily revenues" on public.daily_revenues;
create policy "Consultants read daily revenues" on public.daily_revenues for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read financial closures" on public.financial_period_closures;
create policy "Consultants read financial closures" on public.financial_period_closures for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read capital contributions" on public.capital_contributions;
create policy "Consultants read capital contributions" on public.capital_contributions for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read supplier invoices" on public.supplier_invoices;
create policy "Consultants read supplier invoices" on public.supplier_invoices for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read supplier invoice lines" on public.supplier_invoice_lines;
create policy "Consultants read supplier invoice lines" on public.supplier_invoice_lines for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read supplier invoice VAT" on public.supplier_invoice_vat_summaries;
create policy "Consultants read supplier invoice VAT" on public.supplier_invoice_vat_summaries for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read supplier invoice payments" on public.supplier_invoice_payments;
create policy "Consultants read supplier invoice payments" on public.supplier_invoice_payments for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read employee monthly costs" on public.employee_monthly_costs;
create policy "Consultants read employee monthly costs" on public.employee_monthly_costs for select to authenticated using ((select private.is_consultant()));
drop policy if exists "Consultants read notifications" on public.admin_notifications;
create policy "Consultants read notifications" on public.admin_notifications for select to authenticated using ((select private.is_consultant()) and (kind <> 'note' or created_by = (select auth.uid())));

comment on type public.app_role is 'Ruoli applicativi: admin, employee e consultant (lettura gestionale).';
