"use client";

import { beginAdminOperation, endAdminOperation } from "@/lib/admin-operation-feedback";
import { useMemo, useState, useTransition } from "react";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, FilePenLine, FileUp, ListFilter, ReceiptText, Search, Star, X } from "lucide-react";
import { createManualSupplierInvoice, importSupplierInvoices, updateSupplierInvoice, updateSupplierInvoiceTracking } from "./invoice-actions";

export type SupplierInvoice = {
  id: number;
  source_filename: string;
  document_type: string;
  invoice_number: string;
  issue_date: string;
  currency: string;
  supplier_name: string;
  supplier_vat_country: string | null;
  supplier_vat_number: string;
  supplier_tax_code: string | null;
  supplier_address: string | null;
  customer_name: string;
  customer_vat_number: string | null;
  customer_tax_code: string | null;
  customer_address: string | null;
  description: string | null;
  taxable_cents: number;
  vat_cents: number;
  total_cents: number;
  due_date: string | null;
  payment_status: "unpaid" | "automatic" | "paid";
  paid_date: string | null;
  payment_method: string | null;
  payment_type: "bank_transfer" | "credit_card" | "cash" | "riba" | "direct_debit" | null;
  is_attention: boolean;
  notes: string | null;
  supplier_invoice_lines: {
    id: number;
    line_number: number;
    code: string | null;
    description: string;
    quantity: number | null;
    unit: string | null;
    unit_price_cents: number | null;
    total_cents: number;
    vat_rate: number | null;
  }[];
  supplier_invoice_vat_summaries: {
    id: number;
    vat_rate: number | null;
    taxable_cents: number;
    vat_cents: number;
    nature: string | null;
  }[];
  supplier_invoice_payments: {
    id: number;
    payment_group_number: number;
    installment_number: number;
    payment_terms: string | null;
    method_code: string | null;
    due_date: string | null;
    reference_date: string | null;
    payment_days: number | null;
    amount_cents: number | null;
    beneficiary: string | null;
    bank_name: string | null;
    iban: string | null;
    abi: string | null;
    cab: string | null;
    bic: string | null;
    postal_office_code: string | null;
    payee_first_name: string | null;
    payee_last_name: string | null;
    payee_tax_code: string | null;
    payee_title: string | null;
    payment_code: string | null;
    discount_cents: number | null;
    early_discount_due_date: string | null;
    penalty_cents: number | null;
    penalty_due_date: string | null;
  }[];
};

const euro = (cents: number) => (cents / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const date = (value: string) => new Date(`${value}T12:00:00Z`).toLocaleDateString("it-IT");
const monthLabel = (value: string) => new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}-01T12:00:00Z`));
const PAYMENT_METHODS: Record<string, string> = { MP01: "Contanti", MP02: "Assegno", MP03: "Assegno circolare", MP04: "Contanti presso tesoreria", MP05: "Bonifico", MP06: "Vaglia cambiario", MP07: "Bollettino bancario", MP08: "Carta di pagamento", MP09: "RID", MP10: "RID utenze", MP11: "RID veloce", MP12: "RIBA", MP13: "MAV", MP14: "Quietanza erario", MP15: "Giroconto", MP16: "Domiciliazione bancaria", MP17: "Domiciliazione postale", MP18: "Bollettino postale", MP19: "SEPA Direct Debit", MP20: "SEPA Direct Debit CORE", MP21: "SEPA Direct Debit B2B", MP22: "Trattenuta su somme riscosse", MP23: "PagoPA" };
const INVOICE_PAYMENT_TYPES = { bank_transfer: "BONIFICO", credit_card: "CARTA DI CREDITO", cash: "CONTANTI", riba: "RIBA", direct_debit: "ADDEBITO DIRETTO" } as const;
type InvoicePaymentType = keyof typeof INVOICE_PAYMENT_TYPES;
const paymentMethodLabel = (code: string | null) => code ? PAYMENT_METHODS[code] ?? code : "Non indicata";
const paymentTermsLabel = (code: string | null) => code === "TP01" ? "Pagamento a rate" : code === "TP02" ? "Pagamento completo" : code === "TP03" ? "Anticipo" : code ?? "Condizione non indicata";
const paymentStatusLabel = (status: SupplierInvoice["payment_status"]) => status === "paid" ? "Pagata" : status === "automatic" ? "Pagamento automatico" : "Non pagata";
const paymentStatusRank: Record<SupplierInvoice["payment_status"], number> = { unpaid: 0, automatic: 1, paid: 2 };
const invoiceNote = (invoice: SupplierInvoice) => [invoice.paid_date ? `Pagata il ${date(invoice.paid_date)}` : null, invoice.notes].filter(Boolean).join(" · ");

export function InvoiceManager({ invoices, onBack, readOnly=false }: { invoices: SupplierInvoice[]; onBack: () => void; readOnly?:boolean }) {
  const [upload, setUpload] = useState(false);
  const [manualEntry, setManualEntry] = useState(false);
  const [selected, setSelected] = useState<SupplierInvoice | null>(null);
  const [month, setMonth] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"date_desc" | "date_asc" | "unpaid_first" | "paid_first">("date_desc");
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("all");
  const [paymentTypeFilter, setPaymentTypeFilter] = useState<InvoicePaymentType | "all" | "">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const filteredInvoices = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("it-IT");
    const normalizedAmount = query.replace(/\s/g, "").replace(/\./g, "").replace(",", ".").replace(/[^0-9.-]/g, "");
    const amount = normalizedAmount ? Number(normalizedAmount) : Number.NaN;

    const matches = invoices.filter((invoice) => {
      if (month !== "all" && !invoice.issue_date.startsWith(month)) return false;
      if (unpaidOnly && invoice.payment_status !== "unpaid") return false;
      const invoiceMethods = invoice.supplier_invoice_payments.map((payment) => payment.method_code).filter(Boolean);
      if (paymentMethod !== "all" && !invoiceMethods.includes(paymentMethod) && invoice.payment_method !== paymentMethod) return false;
      if (paymentTypeFilter === "" && invoice.payment_type !== null) return false;
      if (paymentTypeFilter !== "all" && paymentTypeFilter !== "" && invoice.payment_type !== paymentTypeFilter) return false;
      if (!query) return true;
      const supplierMatch = invoice.supplier_name.toLocaleLowerCase("it-IT").includes(query);
      const exactAmountMatch = Number.isFinite(amount) && [invoice.taxable_cents, invoice.total_cents]
        .some((value) => Math.abs(value / 100 - amount) < 0.005);
      const formattedAmountMatch = [invoice.taxable_cents, invoice.total_cents]
        .some((value) => (value / 100).toLocaleString("it-IT", { minimumFractionDigits: 2 }).includes(query));
      return supplierMatch || exactAmountMatch || formattedAmountMatch;
    });

    return matches.sort((a, b) => {
      if (sort === "date_asc") return a.issue_date.localeCompare(b.issue_date) || a.id - b.id;
      if (sort === "unpaid_first") return paymentStatusRank[a.payment_status] - paymentStatusRank[b.payment_status] || b.issue_date.localeCompare(a.issue_date);
      if (sort === "paid_first") return paymentStatusRank[b.payment_status] - paymentStatusRank[a.payment_status] || b.issue_date.localeCompare(a.issue_date);
      return b.issue_date.localeCompare(a.issue_date) || b.id - a.id;
    });
  }, [invoices, month, search, sort, unpaidOnly, paymentMethod, paymentTypeFilter]);

  const availablePaymentMethods = useMemo(() => [...new Set(invoices.flatMap((invoice) => [invoice.payment_method, ...invoice.supplier_invoice_payments.map((payment) => payment.method_code)]).filter((value): value is string => Boolean(value)))].sort((a, b) => paymentMethodLabel(a).localeCompare(paymentMethodLabel(b), "it")), [invoices]);
  const availableMonths = useMemo(() => [...new Set(invoices.map((invoice) => invoice.issue_date.slice(0, 7)))].sort((a, b) => b.localeCompare(a)), [invoices]);

  const pageCount = Math.max(1, Math.ceil(filteredInvoices.length / pageSize));
  const visiblePage = Math.min(page, pageCount);
  const paginatedInvoices = filteredInvoices.slice((visiblePage - 1) * pageSize, visiblePage * pageSize);
  const taxableTotal = filteredInvoices.reduce((sum, invoice) => sum + invoice.taxable_cents, 0);
  const unpaidTotal = filteredInvoices.filter((invoice) => invoice.payment_status === "unpaid").reduce((sum, invoice) => sum + invoice.total_cents, 0);

  const run = (
    action: (data: FormData) => Promise<{ ok: boolean; error?: string; message?: string }>,
    data: FormData,
    done: () => void,
  ) => {
    setError("");
    setMessage("");
    beginAdminOperation();
    startTransition(async () => {
      try {
        const result = await action(data);
        if (!result.ok) {
          setError(result.error ?? "Operazione non riuscita.");
          return;
        }
        setMessage(result.message ?? "Fattura aggiornata.");
        done();
      } finally {
        endAdminOperation();
      }
    });
  };

  return <>
    <section className="invoice-toolbar">
      <div>
        <button type="button" className="invoice-back-link" onClick={onBack}><ArrowLeft size={15} /> Spese</button>
        <p className="admin-kicker">Fatture ricevute</p>
        <h2>Archivio fatture</h2>
        <p>Ogni documento entra nelle spese nel mese della sua data di emissione.</p>
      </div>
      {!readOnly&&<div className="invoice-toolbar-actions">
        <button className="admin-action admin-action-secondary invoice-manual-action" onClick={() => setManualEntry(true)}><FilePenLine size={17} /><span>Inserisci manualmente</span></button>
        <button className="admin-action admin-action-primary admin-action-create" onClick={() => setUpload(true)}><FileUp size={17} /> Importa XML</button>
      </div>}
    </section>

    {(error || message) && <div className={`staff-alert ${message ? "invoice-success" : ""}`}>
      <span>{message || error}</span>
      <button onClick={() => { setError(""); setMessage(""); }}><X size={16} /></button>
    </div>}

    <section className="invoice-filters" aria-label="Filtri archivio fatture">
      <label>
        <span>Mese di competenza</span>
        <select value={month} onChange={(event) => { setMonth(event.target.value); setPage(1); }}>
          <option value="all">Tutti i periodi</option>
          {availableMonths.map((value) => <option value={value} key={value}>{monthLabel(value)}</option>)}
        </select>
      </label>
      <label className="invoice-search">
        <span>Cerca per fornitore o importo</span>
        <div><Search size={16} /><input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Es. fornitore o 120,00" /></div>
      </label>
      <label>
        <span>Ordina elenco</span>
        <select value={sort} onChange={(event) => { setSort(event.target.value as typeof sort); setPage(1); }}>
          <option value="date_desc">Data · più recenti</option>
          <option value="date_asc">Data · meno recenti</option>
          <option value="unpaid_first">Non pagate prima</option>
          <option value="paid_first">Pagate prima</option>
        </select>
      </label>
      <label>
        <span>Modalità di pagamento</span>
        <select value={paymentMethod} onChange={(event) => { setPaymentMethod(event.target.value); setPage(1); }}>
          <option value="all">Tutte le modalità</option>
          {availablePaymentMethods.map((method) => <option value={method} key={method}>{paymentMethodLabel(method)}</option>)}
        </select>
      </label>
      <label>
        <span>Tipo pagamento</span>
        <select value={paymentTypeFilter} onChange={(event) => { setPaymentTypeFilter(event.target.value as InvoicePaymentType | "all" | ""); setPage(1); }}>
          <option value="all">Tutti i tipi</option>
          {Object.entries(INVOICE_PAYMENT_TYPES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          <option value="">Non specificato</option>
        </select>
      </label>
      <button type="button" className={`invoice-unpaid-filter${unpaidOnly ? " active" : ""}`} aria-pressed={unpaidOnly} onClick={() => { setUnpaidOnly((value) => !value); setPage(1); }}>
        <ListFilter size={16}/>
        <span><small>Filtro rapido</small><strong>{unpaidOnly ? "Solo non pagate" : "Mostra non pagate"}</strong></span>
        {unpaidOnly && <Check size={16}/>}
      </button>
    </section>

    <section className="expense-panel invoice-list-panel">
      <div className="invoice-kpis">
        <article><span>Documenti nel risultato</span><strong>{filteredInvoices.length}</strong></article>
        <article><span>Imponibile di competenza</span><strong>{euro(taxableTotal)}</strong></article>
        <article><span>Totale non pagato</span><strong>{euro(unpaidTotal)}</strong></article>
      </div>
      <div className="expense-table-wrap">
        <table className="invoice-table">
          <thead><tr><th>Data emissione</th><th>Fornitore</th><th>Numero</th><th>Imponibile</th><th>Totale</th><th>Pagamento previsto</th><th>Scadenza</th><th>Stato</th><th>Tipo pagamento</th><th>Note</th><th>Attenzione</th></tr></thead>
          <tbody>{paginatedInvoices.map((invoice) => <tr key={invoice.id} className={invoice.is_attention ? "invoice-attention-row" : undefined} onClick={() => setSelected(invoice)}>
            <td>{date(invoice.issue_date)}</td>
            <td><strong>{invoice.supplier_name}</strong><small>P.IVA {invoice.supplier_vat_country}{invoice.supplier_vat_number}</small></td>
            <td>{invoice.invoice_number}</td>
            <td>{euro(invoice.taxable_cents)}</td>
            <td><strong>{euro(invoice.total_cents)}</strong></td>
            <td>{paymentMethodLabel(invoice.supplier_invoice_payments.find((payment) => payment.method_code)?.method_code ?? invoice.payment_method)}</td>
            <td>{invoice.due_date ? date(invoice.due_date) : "Da inserire"}</td>
            <td><span className={`invoice-status ${invoice.payment_status}`}>{paymentStatusLabel(invoice.payment_status)}</span></td>
            <td className={`invoice-type-cell invoice-payment-type-${invoice.payment_type ?? "empty"}`} onClick={(event) => event.stopPropagation()}><select aria-label={`Tipo pagamento fattura ${invoice.invoice_number}`} value={invoice.payment_type ?? ""} disabled={readOnly || pending} onChange={(event) => { const data = new FormData(); data.set("id", String(invoice.id)); data.set("payment_type", event.target.value); data.set("is_attention", String(invoice.is_attention)); run(updateSupplierInvoiceTracking, data, () => {}); }}><option value="">Non specificato</option>{Object.entries(INVOICE_PAYMENT_TYPES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></td>
            <td className="invoice-note-cell">{invoiceNote(invoice) || "—"}</td>
            <td className="invoice-attention-cell" onClick={(event) => event.stopPropagation()}><button type="button" className={`invoice-attention-toggle${invoice.is_attention ? " active" : ""}`} aria-label={invoice.is_attention ? "Rimuovi attenzione" : "Segna da attenzionare"} aria-pressed={invoice.is_attention} disabled={readOnly || pending} onClick={() => { const data = new FormData(); data.set("id", String(invoice.id)); data.set("payment_type", invoice.payment_type ?? ""); data.set("is_attention", String(!invoice.is_attention)); run(updateSupplierInvoiceTracking, data, () => {}); }}><Star size={16} fill={invoice.is_attention ? "currentColor" : "none"}/></button></td>
          </tr>)}</tbody>
        </table>
        {!filteredInvoices.length && <p className="expense-empty">Nessuna fattura corrisponde ai filtri selezionati.</p>}
      </div>
      <footer className="invoice-pagination">
        <label><span>Righe</span><select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}><option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select></label>
        <span>{filteredInvoices.length ? `${(visiblePage - 1) * pageSize + 1}–${Math.min(visiblePage * pageSize, filteredInvoices.length)} di ${filteredInvoices.length}` : "0 risultati"}</span>
        <div><button type="button" aria-label="Pagina precedente" disabled={visiblePage === 1} onClick={() => setPage(visiblePage - 1)}><ChevronLeft size={17} /></button><strong>Pagina {visiblePage} di {pageCount}</strong><button type="button" aria-label="Pagina successiva" disabled={visiblePage === pageCount} onClick={() => setPage(visiblePage + 1)}><ChevronRight size={17} /></button></div>
      </footer>
    </section>

    {upload && <div className="admin-modal-backdrop"><section className="admin-modal">
      <button className="modal-close" onClick={() => setUpload(false)}><X /></button>
      <span className="invoice-upload-icon"><FileUp /></span>
      <p className="admin-kicker">Importazione FatturaPA</p><h2>Carica file XML</h2>
      <p className="employee-extra-intro">Puoi selezionare fino a 20 file. Allegati PDF e XML originale non vengono archiviati.</p>
      <form onSubmit={(event) => { event.preventDefault(); run(importSupplierInvoices, new FormData(event.currentTarget), () => setUpload(false)); }}>
        <label className="invoice-dropzone"><input name="invoice_files" type="file" accept=".xml,text/xml,application/xml" multiple required /><ReceiptText /><strong>Seleziona le fatture XML</strong><small>Massimo 20 file XML, fino a 8 MB per singolo file</small></label>
        <div className="modal-actions"><button type="button" className="admin-action admin-action-secondary" onClick={() => setUpload(false)}>Annulla</button><button className="admin-action admin-action-primary" disabled={pending}>{pending ? "Importazione…" : "Importa fatture"}</button></div>
      </form>
    </section></div>}

    {manualEntry && <ManualInvoiceModal pending={pending} onClose={() => setManualEntry(false)} onSave={(data) => run(createManualSupplierInvoice, data, () => setManualEntry(false))} />}

    {selected && <InvoiceDetail invoice={selected} readOnly={readOnly} pending={pending} onClose={() => setSelected(null)} onSave={(data) => run(updateSupplierInvoice, data, () => setSelected(null))} />}
  </>;
}

function ManualInvoiceModal({ pending, onClose, onSave }: { pending: boolean; onClose: () => void; onSave: (data: FormData) => void }) {
  const [taxable, setTaxable] = useState("");
  const [vatRate, setVatRate] = useState("22");
  const taxableNumber = Number(taxable.replace(",", ".")) || 0;
  const vatRateNumber = Number(vatRate.replace(",", ".")) || 0;
  const total = taxableNumber * (1 + vatRateNumber / 100);

  return <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="admin-modal admin-modal-wide manual-invoice-modal">
      <button className="modal-close" aria-label="Chiudi" onClick={onClose}><X /></button>
      <span className="invoice-upload-icon"><FilePenLine /></span>
      <p className="admin-kicker">Caso eccezionale</p>
      <h2>Inserisci fattura manualmente</h2>
      <p className="employee-extra-intro">Usa questa funzione solo quando non puoi recuperare il file XML. La fattura sarà registrata tra le spese.</p>
      <form className="admin-edit-grid" onSubmit={(event) => { event.preventDefault(); onSave(new FormData(event.currentTarget)); }}>
        <label className="admin-field"><span>Tipo documento</span><select name="document_type" defaultValue="TD01"><option value="TD01">Fattura</option><option value="TD04">Nota di credito</option></select></label>
        <label className="admin-field"><span>Numero fattura</span><input name="invoice_number" required /></label>
        <label className="admin-field admin-field-wide"><span>Fornitore</span><input name="supplier_name" required /></label>
        <label className="admin-field"><span>Partita IVA fornitore</span><input name="supplier_vat_number" inputMode="numeric" required /></label>
        <label className="admin-field"><span>Data emissione</span><input name="issue_date" type="date" required /></label>
        <label className="admin-field"><span>Imponibile (€)</span><input name="taxable_amount" type="text" inputMode="decimal" autoComplete="off" placeholder="0,00" value={taxable} onChange={(event) => setTaxable(event.target.value)} required /></label>
        <label className="admin-field"><span>IVA (%)</span><input name="vat_rate" type="text" inputMode="decimal" autoComplete="off" value={vatRate} onChange={(event) => setVatRate(event.target.value)} required /></label>
        <label className="admin-field"><span>Totale documento</span><input className="revenue-calculated-input" value={euro(Math.round(total * 100))} readOnly /></label>
        <label className="admin-field"><span>Scadenza <small>(facoltativa)</small></span><input name="due_date" type="date" /></label>
        <label className="admin-field"><span>Modalità di pagamento</span><select name="payment_method" defaultValue=""><option value="">Non indicata</option>{Object.entries(PAYMENT_METHODS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        <label className="admin-field"><span>Stato</span><select name="payment_status" defaultValue="unpaid"><option value="unpaid">Non pagata</option><option value="automatic">Pagamento automatico</option><option value="paid">Pagata</option></select></label>
        <label className="admin-field admin-field-wide"><span>Descrizione <small>(facoltativa)</small></span><textarea name="description" rows={3} placeholder="Breve descrizione della fornitura" /></label>
        <label className="admin-field admin-field-wide"><span>Note gestionali <small>(facoltative)</small></span><textarea name="notes" rows={3} placeholder="Aggiungi una nota interna sulla fattura" /></label>
        <div className="modal-actions admin-field-wide"><button type="button" className="admin-action admin-action-secondary" onClick={onClose}>Annulla</button><button className="admin-action admin-action-primary" disabled={pending}>{pending ? "Registrazione…" : "Registra fattura"}</button></div>
      </form>
    </section>
  </div>;
}

function InvoiceDetail({ invoice, readOnly=false, pending, onClose, onSave }: { invoice: SupplierInvoice; readOnly?:boolean; pending: boolean; onClose: () => void; onSave: (data: FormData) => void }) {
  return <div className="admin-modal-backdrop invoice-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="admin-modal invoice-document">
      <button className="modal-close" aria-label="Chiudi fattura" onClick={onClose}><X /></button>
      <header>
        <div><span className="invoice-document-mark"><ReceiptText size={18} /></span><p className="admin-kicker">Fattura ricevuta</p><h2>{invoice.supplier_name}</h2><small className="invoice-file-name">{invoice.source_filename}</small></div>
        <div className="invoice-number-block"><small>Fattura numero</small><strong>{invoice.invoice_number}</strong><span>del {date(invoice.issue_date)}</span></div>
      </header>
      <section className="invoice-parties">
        <article><small>Fornitore</small><strong>{invoice.supplier_name}</strong><span>{invoice.supplier_address}</span><span>P.IVA {invoice.supplier_vat_country}{invoice.supplier_vat_number}</span>{invoice.supplier_tax_code && <span>C.F. {invoice.supplier_tax_code}</span>}</article>
        <article><small>Cliente</small><strong>{invoice.customer_name}</strong><span>{invoice.customer_address}</span><span>P.IVA {invoice.customer_vat_number}</span>{invoice.customer_tax_code && <span>C.F. {invoice.customer_tax_code}</span>}</article>
      </section>
      {invoice.description && <p className="invoice-cause"><small>Causale</small>{invoice.description}</p>}
      <div className="expense-table-wrap invoice-lines-wrap"><table><thead><tr><th>Descrizione</th><th>Q.tà</th><th>Prezzo</th><th>IVA</th><th>Totale</th></tr></thead><tbody>{invoice.supplier_invoice_lines.map((line) => <tr key={line.id}><td><strong>{line.description}</strong>{line.code && <small>{line.code}</small>}</td><td>{line.quantity ?? "—"} {line.unit}</td><td>{line.unit_price_cents === null ? "—" : euro(line.unit_price_cents)}</td><td>{line.vat_rate === null ? "—" : `${line.vat_rate}%`}</td><td>{euro(line.total_cents)}</td></tr>)}</tbody></table></div>
      <section className="invoice-payment-details">
        <header><div><p className="admin-kicker">Dati dall’XML</p><h3>Informazioni di pagamento</h3></div><span>{invoice.supplier_invoice_payments.length} {invoice.supplier_invoice_payments.length === 1 ? "pagamento" : "rate"}</span></header>
        {invoice.supplier_invoice_payments.length ? <div className="invoice-payment-grid">{invoice.supplier_invoice_payments.map((payment) => <article key={payment.id}>
          <div className="invoice-payment-heading"><span>{paymentMethodLabel(payment.method_code)}</span><strong>{payment.amount_cents === null ? "Importo non indicato" : euro(payment.amount_cents)}</strong></div>
          <dl>
            <div><dt>Condizioni</dt><dd>{paymentTermsLabel(payment.payment_terms)}</dd></div>
            <div><dt>Scadenza</dt><dd>{payment.due_date ? date(payment.due_date) : "Non indicata"}</dd></div>
            {payment.reference_date && <div><dt>Data riferimento</dt><dd>{date(payment.reference_date)}{payment.payment_days !== null ? ` · ${payment.payment_days} giorni` : ""}</dd></div>}
            {payment.beneficiary && <div><dt>Beneficiario</dt><dd>{payment.beneficiary}</dd></div>}
            {payment.bank_name && <div><dt>Istituto</dt><dd>{payment.bank_name}</dd></div>}
            {payment.iban && <div className="payment-wide"><dt>IBAN</dt><dd>{payment.iban}</dd></div>}
            {(payment.abi || payment.cab || payment.bic) && <div className="payment-wide"><dt>Coordinate</dt><dd>{[payment.abi && `ABI ${payment.abi}`, payment.cab && `CAB ${payment.cab}`, payment.bic && `BIC ${payment.bic}`].filter(Boolean).join(" · ")}</dd></div>}
            {payment.payment_code && <div><dt>Codice pagamento</dt><dd>{payment.payment_code}</dd></div>}
            {(payment.payee_first_name || payment.payee_last_name) && <div><dt>Quietanzante</dt><dd>{[payment.payee_title, payment.payee_first_name, payment.payee_last_name].filter(Boolean).join(" ")}</dd></div>}
            {payment.discount_cents !== null && <div><dt>Sconto anticipato</dt><dd>{euro(payment.discount_cents)}{payment.early_discount_due_date ? ` entro ${date(payment.early_discount_due_date)}` : ""}</dd></div>}
            {payment.penalty_cents !== null && <div><dt>Penale ritardo</dt><dd>{euro(payment.penalty_cents)}{payment.penalty_due_date ? ` dal ${date(payment.penalty_due_date)}` : ""}</dd></div>}
          </dl>
        </article>)}</div> : <p className="invoice-payment-empty">L’XML importato non contiene dettagli di pagamento. Reimporta il file dopo aver eseguito la nuova migrazione.</p>}
      </section>
      <section className="invoice-totals"><span>Imponibile <strong>{euro(invoice.taxable_cents)}</strong></span><span>IVA <strong>{euro(invoice.vat_cents)}</strong></span><span>Totale documento <strong>{euro(invoice.total_cents)}</strong></span></section>
      {readOnly?<section className="invoice-payment invoice-payment-readonly"><div><small>Scadenza pagamento</small><strong>{invoice.due_date?date(invoice.due_date):"Non indicata"}</strong></div><div><small>Stato</small><strong>{paymentStatusLabel(invoice.payment_status)}</strong></div><div className="invoice-notes-field"><small>Note</small><p>{invoice.notes||"Nessuna nota"}</p></div></section>:<form className="invoice-payment" onSubmit={(event) => { event.preventDefault(); onSave(new FormData(event.currentTarget)); }}>
        <input type="hidden" name="id" value={invoice.id} />
        <label className="admin-field"><span>Scadenza pagamento</span><input name="due_date" type="date" defaultValue={invoice.due_date ?? ""} /></label>
        <label className="admin-field"><span>Stato</span><select name="payment_status" defaultValue={invoice.payment_status}><option value="unpaid">Non pagata</option><option value="automatic">Pagamento automatico</option><option value="paid">Pagata</option></select></label>
        <label className="admin-field invoice-notes-field"><span>Note</span><textarea name="notes" rows={3} defaultValue={invoice.notes ?? ""} placeholder="Aggiungi una nota interna"/><small>{invoice.paid_date ? `Catalogata come pagata il ${date(invoice.paid_date)}` : "La data di pagamento verrà aggiunta automaticamente quando imposti Pagata."}</small></label>
        <button className="admin-action admin-action-primary invoice-save-status" disabled={pending}><Check size={17} strokeWidth={3} /><span>{pending ? "Salvataggio…" : "Salva stato"}</span></button>
      </form>}
    </section>
  </div>;
}
