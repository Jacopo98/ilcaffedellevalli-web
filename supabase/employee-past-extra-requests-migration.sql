-- Esegui una sola volta dopo employee-past-shift-changes-migration.sql.
-- Consente ai dipendenti di proporre ore extra fino a due mesi nel passato,
-- mantenendo il limite già previsto per le richieste di modifica turno.

drop policy if exists "Employees create own shift requests"
on public.shift_change_requests;

create policy "Employees create own shift requests"
on public.shift_change_requests
for insert
to authenticated
with check (
  employee_id = (select private.current_employee_id())
  and requested_by = (select auth.uid())
  and status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
  and (
    (
      request_type = 'add_extra'
      and work_shift_id is null
      and proposed_date >= (current_date - interval '2 months')::date
    )
    or
    (
      request_type = 'change_shift'
      and proposed_date >= (current_date - interval '2 months')::date
      and work_shift_id in (
        select id
        from public.work_shifts
        where employee_id = (select private.current_employee_id())
          and shift_date >= (current_date - interval '2 months')::date
      )
    )
  )
);

comment on policy "Employees create own shift requests"
on public.shift_change_requests is
  'Ore extra e modifiche ai turni personali proponibili fino a due mesi nel passato.';
