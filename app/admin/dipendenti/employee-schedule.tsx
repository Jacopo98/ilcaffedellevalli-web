"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { beginAdminOperation, endAdminOperation } from "@/lib/admin-operation-feedback";
import type { CSSProperties } from "react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Copy, Download, Expand, FileOutput, FileSpreadsheet, Mail, MessageCircle, Minimize2, Plus, Printer, Send, Settings, Sparkles, Trash2, Users, X } from "lucide-react";
import { clearWeek, createEmployee, createShift, deleteShift, duplicateWeek, linkEmployeeAccount, reviewExtraRequest, reviewShiftChangeRequest, sendWeeklyScheduleEmail, updateEmployee, updateShift, type EmployeeActionResult } from "./actions";
import { applyShiftRebalance, buildShiftRebalance, type RebalanceProposal } from "./rebalance-actions";
import { applyCallAdjustment, buildCallAdjustment, type CallAdjustmentProposal } from "./call-adjustment-actions";
import { PeriodPicker } from "../spese/period-picker";

type Employee = { id: number; first_name: string; last_name: string; phone: string | null; email: string | null; tax_code: string | null; iban: string | null; birth_date: string | null; residence_address: string | null; emergency_contact_name: string | null; emergency_contact_phone: string | null; role_title: string; hire_date: string | null; contract_level: string | null; contract_type: "indefinite" | "fixed_term" | "on_call"; intermittent_communication_code: string | null; ral_cents: number | null; contract_start: string | null; contract_end: string | null; weekly_contract_hours: number | null; notes: string | null; color: string; is_active: boolean };
type EntryType = "work" | "extra" | "rol" | "holiday" | "sick" | "request";
type EmployeeAccount = { id:string; email:string; display_name:string|null; employee_id:number|null; role:"admin"|"employee" };
type ShiftRequest = { id:number;employee_id:number;work_shift_id:number|null;request_type:"add_extra"|"change_shift";original_date:string|null;original_start_time:string|null;original_end_time:string|null;proposed_date:string;proposed_start_time:string;proposed_end_time:string;notes:string|null;status:"pending"|"approved"|"rejected";created_at:string };
type Shift = { id: number; employee_id: number; entry_type: EntryType; shift_date: string; start_time: string; end_time: string; actual_start_time: string | null; actual_end_time: string | null; break_minutes: number; notes: string | null; approval_status:"pending"|"approved"|"rejected"; request_id?:number };
type ShiftDraft = { id?: number; employeeId: number; entryType: EntryType; date: string; start: string; end: string; actualStart: string; actualEnd: string; breakMinutes: number; notes: string; approvalStatus:"pending"|"approved"|"rejected" };
type ShiftCardStyle = CSSProperties & { "--mobile-left": string; "--mobile-width": string; "--mobile-row": number; "--print-top": string; "--print-height": string; "--print-left": string; "--print-width": string; "--screen-top": string; "--screen-height": string; "--screen-left": string; "--screen-width": string };
type IntermittentArtifact = { folderId:string;folderUrl:string;files:Array<{id:string;name:string;mimeType:string}> };

const DAY_NAMES = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
const START_HOUR = 4;
const END_HOUR = 16;
const HOUR_HEIGHT = 54;
const ENTRY_LABELS: Record<EntryType, string> = { work: "Lavoro", extra: "EXTRA", rol: "ROL", holiday: "Ferie", sick: "Malattia", request:"DA APPROVARE" };
const ENTRY_COLORS: Record<EntryType, string> = { work: "", extra: "", rol: "#3978C5", holiday: "#248A73", sick: "#D94F70", request:"#7C3AED" };

function fromIso(value: string) { return new Date(`${value}T12:00:00Z`); }
function iso(date: Date) { return date.toISOString().slice(0, 10); }
function addDays(value: string, amount: number) { const date = fromIso(value); date.setUTCDate(date.getUTCDate() + amount); return iso(date); }
function labelDate(value: string) { return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", timeZone: "UTC" }).format(fromIso(value)); }
function minutes(value: string) { const [hour, minute] = value.slice(0, 5).split(":").map(Number); return hour * 60 + minute; }
function time(minutesValue: number) { const safe = Math.max(0, Math.min(1439, minutesValue)); return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`; }
function duration(shift: Shift) { const start = shift.actual_start_time || shift.start_time; const end = shift.actual_end_time || shift.end_time; return Math.max(0, (minutes(end) - minutes(start) - shift.break_minutes) / 60); }
function hoursLabel(value: number) { return `${value.toLocaleString("it-IT", { minimumFractionDigits: value % 1 ? 1 : 0, maximumFractionDigits: 2 })} h`; }
function rangeHoursLabel(start: string, end: string, breakMinutes = 0) { return hoursLabel(Math.max(0, minutes(end) - minutes(start) - breakMinutes) / 60); }
function employeeDate(value: string | null) { return value ? new Date(`${value}T12:00:00Z`).toLocaleDateString("it-IT", { timeZone: "UTC" }) : "—"; }
function contractTypeLabel(value: Employee["contract_type"]) { return value === "fixed_term" ? "Tempo determinato" : value === "on_call" ? "A chiamata" : "Tempo indeterminato"; }
function arrangeShifts(dayShifts: Shift[]) {
  const arranged: { shift: Shift; lane: number; laneCount: number }[] = [];
  let laneEnds: number[] = [];
  let group: { shift: Shift; lane: number; laneCount: number }[] = [];
  let groupEnd = -1;
  const finishGroup = () => { const count = Math.max(1, laneEnds.length); group.forEach((entry) => { entry.laneCount = count; }); };
  [...dayShifts].sort((a, b) => minutes(a.start_time) - minutes(b.start_time)).forEach((shift) => {
    const start = minutes(shift.start_time);
    if (start >= groupEnd) { finishGroup(); laneEnds = []; group = []; }
    let lane = laneEnds.findIndex((end) => end <= start);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(minutes(shift.end_time)); }
    else laneEnds[lane] = minutes(shift.end_time);
    const entry = { shift, lane, laneCount: 1 };
    arranged.push(entry); group.push(entry);
    groupEnd = Math.max(groupEnd, minutes(shift.end_time));
  });
  finishGroup();
  return arranged;
}

export function EmployeeSchedule({ readOnly=false, employees, shifts, shiftRequests, employeeAccounts, intermittentRecipients, weekStart, openFullscreen = false, initialTab = "calendar" }: { readOnly?:boolean; employees: Employee[]; shifts: Shift[]; shiftRequests:ShiftRequest[]; employeeAccounts:EmployeeAccount[]; intermittentRecipients:string[]; weekStart: string; openFullscreen?: boolean; initialTab?: "calendar" | "employees" }) {
  const router = useRouter();
  const [tab, setTab] = useState<"calendar" | "employees">(initialTab);
  const [draft, setDraft] = useState<ShiftDraft | null>(null);
  const [employeeEditor, setEmployeeEditor] = useState<Employee | "new" | null>(null);
  const [requestReview, setRequestReview] = useState<ShiftRequest | null>(null);
  const [selected, setSelected] = useState<number[]>(employees.filter((employee) => employee.is_active).map((employee) => employee.id));
  const [reportMonth, setReportMonth] = useState(weekStart.slice(0, 7));
  const [reportIncludesExtra, setReportIncludesExtra] = useState(false);
  const [error, setError] = useState("");
  const [weekOperation, setWeekOperation] = useState<"duplicate" | "clear" | null>(null);
  const [mailOpen, setMailOpen] = useState(false);
  const [mailRecipients, setMailRecipients] = useState<number[]>([]);
  const [mailSending, setMailSending] = useState(false);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const [rebalanceOpen,setRebalanceOpen]=useState(false);
  const [rebalanceMonth,setRebalanceMonth]=useState(weekStart.slice(0,7));
  const [rebalanceEmployees,setRebalanceEmployees]=useState<number[]>(employees.filter(employee=>employee.is_active&&employee.contract_type!=="on_call").map(employee=>employee.id));
  const [rebalanceProposal,setRebalanceProposal]=useState<RebalanceProposal|null>(null);
  const [rebalanceBusy,setRebalanceBusy]=useState(false);
  const [intermittentOpen,setIntermittentOpen]=useState(false);
  const [intermittentFrom,setIntermittentFrom]=useState(weekStart);
  const [intermittentTo,setIntermittentTo]=useState(addDays(weekStart,6));
  const [intermittentEmployees,setIntermittentEmployees]=useState<number[]>(employees.filter(employee=>employee.is_active&&employee.contract_type==="on_call").map(employee=>employee.id));
  const [intermittentBusy,setIntermittentBusy]=useState(false);
  const [intermittentStatus,setIntermittentStatus]=useState<{type:"success"|"error";message:string;folderUrl?:string}|null>(null);
  const [intermittentArtifact,setIntermittentArtifact]=useState<IntermittentArtifact|null>(null);
  const [intermittentRecipientText,setIntermittentRecipientText]=useState(intermittentRecipients.join("\n"));
  const [intermittentEmailBusy,setIntermittentEmailBusy]=useState(false);
  const [intermittentEmailStatus,setIntermittentEmailStatus]=useState<{type:"success"|"error";message:string}|null>(null);
  const [callAdjustment,setCallAdjustment]=useState<CallAdjustmentProposal|null>(null);
  const [callAdjustmentBusy,setCallAdjustmentBusy]=useState(false);
  const [callAdjustmentError,setCallAdjustmentError]=useState("");
  const [notice, setNotice] = useState("");
  const [sourceWeek, setSourceWeek] = useState(weekStart);
  const [expanded, setExpanded] = useState(openFullscreen);
  const [pending, startTransition] = useTransition();
  const dragStart = useRef<{ date: string; minute: number } | null>(null);
  const pageRef = useRef<HTMLElement | null>(null);
  const days = useMemo(() => DAY_NAMES.map((name, index) => ({ name, date: addDays(weekStart, index) })), [weekStart]);
  const employeeMap = useMemo(() => new Map(employees.map((employee) => [employee.id, employee])), [employees]);
  const calendarShifts = useMemo(() => [...shifts, ...shiftRequests.map((request) => ({ id:-request.id, employee_id:request.employee_id, entry_type:"request" as const, shift_date:request.proposed_date, start_time:request.proposed_start_time, end_time:request.proposed_end_time, actual_start_time:null, actual_end_time:null, break_minutes:0, notes:request.notes, approval_status:"pending" as const, request_id:request.id }))], [shifts, shiftRequests]);
  const totals = useMemo(() => employees.map((employee) => {
    const approvedShifts = shifts.filter((shift) => shift.employee_id === employee.id && shift.approval_status === "approved");
    const regularHours = approvedShifts.filter((shift) => shift.entry_type === "work").reduce((sum, shift) => sum + duration(shift), 0);
    const extraHours = approvedShifts.filter((shift) => shift.entry_type === "extra").reduce((sum, shift) => sum + duration(shift), 0);
    const hours = approvedShifts.reduce((sum, shift) => sum + duration(shift), 0);
    return { employee, hours, regularHours, extraHours };
  }).filter((entry) => entry.hours > 0 || entry.employee.is_active), [employees, shifts]);
  const mailCandidates = useMemo(() => employees.filter((employee) => employee.email && shifts.some((shift) => shift.employee_id === employee.id && shift.approval_status === "approved")).map((employee) => ({
    employee,
    hours: shifts.filter((shift) => shift.employee_id === employee.id && shift.approval_status === "approved").reduce((sum, shift) => sum + duration(shift), 0),
    isAdmin: employeeAccounts.some((account) => account.role === "admin" && (account.employee_id === employee.id || account.email.trim().toLowerCase() === employee.email?.trim().toLowerCase())),
  })), [employees, employeeAccounts, shifts]);

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", onEscape);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", onEscape); };
  }, [expanded]);

  function run(action: (data: FormData) => Promise<EmployeeActionResult>, data: FormData, close: () => void) {
    setError("");
    beginAdminOperation();
    startTransition(async () => {
      try {
        const result = await action(data);
        if (!result.ok) { setError(result.error || "Operazione non riuscita."); return; }
        close();
      } finally {
        endAdminOperation();
      }
    });
  }
  function newShift(date: string, start = "06:00", end = "10:00", entryType?: EntryType) {
    const first = employees.find((employee) => employee.is_active);
    if (!first) { setError("Aggiungi prima un dipendente attivo."); return; }
    setDraft({ employeeId: first.id, entryType:entryType??(first.contract_type==="on_call"?"extra":"work"), date, start, end, actualStart: "", actualEnd: "", breakMinutes: 0, notes: "", approvalStatus:"approved" });
  }
  function editShift(shift: Shift) { if(shift.request_id){setRequestReview(shiftRequests.find(request=>request.id===shift.request_id)??null);return} setDraft({ id: shift.id, employeeId: shift.employee_id, entryType: shift.entry_type, date: shift.shift_date, start: shift.start_time.slice(0, 5), end: shift.end_time.slice(0, 5), actualStart: shift.actual_start_time?.slice(0, 5) ?? "", actualEnd: shift.actual_end_time?.slice(0, 5) ?? "", breakMinutes: shift.break_minutes, notes: shift.notes ?? "", approvalStatus:shift.approval_status }); }
  function pointerMinute(event: React.PointerEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const horizontalTimeline = window.innerWidth <= 850 && !(expanded && window.innerWidth >= 640);
    const progress = horizontalTimeline ? (event.clientX - rect.left) / rect.width : (event.clientY - rect.top) / rect.height;
    const raw = START_HOUR * 60 + progress * ((END_HOUR - START_HOUR) * 60);
    return Math.round(raw / 15) * 15;
  }
  function beginDrag(event: React.PointerEvent<HTMLElement>, date: string) {
    if ((event.target as HTMLElement).closest("button")) return;
    dragStart.current = { date, minute: pointerMinute(event) };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function endDrag(event: React.PointerEvent<HTMLElement>, date: string) {
    const start = dragStart.current; dragStart.current = null;
    if (!start || start.date !== date) return;
    const end = pointerMinute(event);
    const from = Math.max(START_HOUR * 60, Math.min(start.minute, end));
    const to = Math.min(END_HOUR * 60, Math.max(start.minute, end, from + 60));
    newShift(date, time(from), time(to));
  }
  function shareText() {
    const chosen = employees.filter((employee) => selected.includes(employee.id));
    const lines = [`Turni · ${labelDate(weekStart)} – ${labelDate(addDays(weekStart, 6))}`, ""];
    chosen.forEach((employee) => {
      lines.push(`*${employee.first_name} ${employee.last_name}*`.trim());
      shifts.filter((shift) => shift.employee_id === employee.id).forEach((shift) => {
        const day = days.find((entry) => entry.date === shift.shift_date);
        lines.push(`${day?.name ?? shift.shift_date}: ${shift.start_time.slice(0, 5)}–${shift.end_time.slice(0, 5)} · ${ENTRY_LABELS[shift.entry_type]}`);
      });
      const total = totals.find((entry) => entry.employee.id === employee.id)?.hours ?? 0;
      lines.push(`Totale: ${hoursLabel(total)}`, "");
    });
    return lines.join("\n");
  }
  function whatsapp() {
    if (!selected.length) { setError("Seleziona almeno un dipendente."); return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(shareText())}`, "_blank", "noopener,noreferrer");
  }
  async function visualSchedulePdf(employeeIds: number[]) {
    const target = pageRef.current;
    if (!target) throw new Error("Calendario non disponibile.");
    flushSync(() => setSelected(employeeIds));
    await document.fonts.ready;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    target.classList.add("schedule-capture-mode");
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
      const canvas = await html2canvas(target, { backgroundColor: "#ffffff", scale: 1.5, useCORS: true, logging: false, windowWidth: 1400, scrollX: 0, scrollY: 0 });
      const documentPdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
      const pageWidth = documentPdf.internal.pageSize.getWidth(), pageHeight = documentPdf.internal.pageSize.getHeight(), margin = 5;
      const scale = Math.min((pageWidth - margin * 2) / canvas.width, (pageHeight - margin * 2) / canvas.height);
      const width = canvas.width * scale, height = canvas.height * scale;
      documentPdf.addImage(canvas.toDataURL("image/jpeg", .94), "JPEG", (pageWidth - width) / 2, (pageHeight - height) / 2, width, height, undefined, "FAST");
      return documentPdf.output("datauristring").split(",")[1];
    } finally { target.classList.remove("schedule-capture-mode"); }
  }
  async function sendSelectedSchedules() {
    const originalSelection = [...selected];
    const recipients = mailCandidates.filter(({ employee }) => mailRecipients.includes(employee.id));
    setError(""); setNotice(""); setMailSending(true);
    flushSync(() => setMailOpen(false));
    let sent = 0; const failures: string[] = [];
    try {
      for (const { employee, isAdmin } of recipients) {
        const exportIds = isAdmin ? employees.filter((item) => shifts.some((shift) => shift.employee_id === item.id && shift.approval_status === "approved")).map((item) => item.id) : [employee.id];
        try {
          const pdfBase64 = await visualSchedulePdf(exportIds);
          const data = new FormData(); data.set("week", weekStart); data.set("employee_id", String(employee.id)); data.set("pdf_base64", pdfBase64);
          const result = await sendWeeklyScheduleEmail(data);
          if (result.ok) sent++; else failures.push(result.error ?? employee.first_name);
        } catch (cause) { failures.push(cause instanceof Error ? `${employee.first_name}: ${cause.message}` : `${employee.first_name}: generazione PDF non riuscita`); }
      }
    } finally { flushSync(() => setSelected(originalSelection)); setMailSending(false); }
    if (sent) setNotice(`Calendario inviato a ${sent} ${sent === 1 ? "destinatario" : "destinatari"}.`);
    if (failures.length) setError(`Invio${sent ? " parziale" : " non riuscito"}: ${failures.join(" · ")}`);
  }
  async function generateRebalance(){setRebalanceBusy(true);setError("");beginAdminOperation();try{const result=await buildShiftRebalance(rebalanceMonth,rebalanceEmployees);if(!result.ok||!result.proposal){setError(result.error||"Analisi non riuscita");return}setRebalanceProposal(result.proposal);setRebalanceOpen(false)}finally{setRebalanceBusy(false);endAdminOperation()}}
  async function approveRebalance(){if(!rebalanceProposal)return;setRebalanceBusy(true);setError("");beginAdminOperation();try{const result=await applyShiftRebalance(rebalanceProposal);if(!result.ok){setError(result.error||"Applicazione non riuscita");return}setNotice(result.message||"Riordino applicato.");setRebalanceProposal(null);router.refresh()}finally{setRebalanceBusy(false);endAdminOperation()}}
  async function generateIntermittentReport(){setIntermittentBusy(true);setIntermittentStatus(null);setIntermittentArtifact(null);setIntermittentEmailStatus(null);setError("");setNotice("");beginAdminOperation();try{const response=await fetch("/api/employees/intermittent-report",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({from:intermittentFrom,to:intermittentTo,employeeIds:intermittentEmployees})});const result=await response.json() as {error?:string;rows?:number;xmlFiles?:number;folderId?:string;folderUrl?:string;files?:IntermittentArtifact["files"]};if(!response.ok)throw new Error(result.error||"Generazione non riuscita.");const rows=String(result.rows??0),xml=String(result.xmlFiles??0);const message=`Operazione completata: ${rows} righe elaborate e ${xml} ${xml==="1"?"file XML salvato":"file XML salvati"} su Drive.`;if(result.folderId&&result.folderUrl&&result.files)setIntermittentArtifact({folderId:result.folderId,folderUrl:result.folderUrl,files:result.files});setIntermittentStatus({type:"success",message,folderUrl:result.folderUrl});setNotice(message)}catch(value){const message=value instanceof Error?value.message:"Generazione non riuscita.";setIntermittentStatus({type:"error",message});setError(message)}finally{setIntermittentBusy(false);endAdminOperation()}}
  async function sendIntermittentEmail(){if(!intermittentArtifact)return;const recipients=[...new Set(intermittentRecipientText.split(/[\s,;]+/).map(value=>value.trim().toLowerCase()).filter(Boolean))];if(!recipients.length){setIntermittentEmailStatus({type:"error",message:"Inserisci almeno un indirizzo email."});return}setIntermittentEmailBusy(true);setIntermittentEmailStatus(null);beginAdminOperation();try{const response=await fetch("/api/employees/intermittent-report/email",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recipients,folderId:intermittentArtifact.folderId,files:intermittentArtifact.files})});const result=await response.json() as {error?:string;recipients?:number;sent?:boolean};if(!response.ok)throw new Error(result.error||"Invio non riuscito.");setIntermittentEmailStatus({type:"success",message:`Email inviata correttamente a ${result.recipients??recipients.length} ${recipients.length===1?"destinatario":"destinatari"}.`})}catch(value){setIntermittentEmailStatus({type:"error",message:value instanceof Error?value.message:"Invio non riuscito."})}finally{setIntermittentEmailBusy(false);endAdminOperation()}}
  async function prepareCallAdjustment(){setCallAdjustmentBusy(true);setCallAdjustmentError("");setError("");beginAdminOperation();try{const result=await buildCallAdjustment(intermittentFrom,intermittentTo,intermittentEmployees);if(!result.ok||!result.proposal){setIntermittentEmailStatus({type:"error",message:result.error||"Analisi non riuscita."});return}setCallAdjustment(result.proposal)}finally{setCallAdjustmentBusy(false);endAdminOperation()}}
  async function approveCallAdjustment(){if(!callAdjustment)return;setCallAdjustmentBusy(true);setCallAdjustmentError("");beginAdminOperation();try{const result=await applyCallAdjustment(callAdjustment);if(!result.ok){setCallAdjustmentError(result.error||"Applicazione non riuscita.");return}setNotice(result.message||"Orari aggiornati.");setIntermittentStatus({type:"success",message:result.message||"Orari aggiornati correttamente.",folderUrl:intermittentArtifact?.folderUrl});setCallAdjustment(null);router.refresh()}finally{setCallAdjustmentBusy(false);endAdminOperation()}}
  const nextWeek = addDays(weekStart, 7);
  const sourceWeeks = Array.from({ length: 4 }, (_, index) => addDays(weekStart, index * -7));

  return (
    <main ref={pageRef} className={`admin-container staff-page${readOnly?" consultant-read-only":""}`} onChangeCapture={event=>{const target=event.target;if(draft&&!draft.id&&target instanceof HTMLSelectElement&&target.name==="employee_id"){const employeeId=Number(target.value);const employee=employeeMap.get(employeeId);if(employee)setDraft(current=>current?{...current,employeeId,entryType:current.entryType==="work"||current.entryType==="extra"?(employee.contract_type==="on_call"?"extra":"work"):current.entryType}:current)}}}>
      <div className="staff-topbar"><Link className="admin-inline-link" href="/admin"><ArrowLeft size={15} /> Dashboard</Link><div className="staff-tabs"><button className={tab === "calendar" ? "active" : ""} onClick={() => setTab("calendar")}><Clock3 size={16} /> Turni</button><button className={tab === "employees" ? "active" : ""} onClick={() => setTab("employees")}><Users size={16} /> Dipendenti</button></div></div>
      <header className="staff-heading"><div><p className="admin-kicker">Organizzazione</p><h1>Dipendenti e turni</h1><p>Programma la settimana, controlla le ore e condividi il calendario.</p></div><div className="staff-heading-actions">{tab === "employees" && <><button className="admin-action admin-action-secondary employee-account-settings" aria-label="Gestisci associazioni account" title="Associa account dipendenti" onClick={() => setAccountSettingsOpen(true)}><Settings size={17}/></button><button className="admin-action admin-action-primary admin-action-create" onClick={() => setEmployeeEditor("new")}><Plus size={16} /> Nuovo dipendente</button></>}</div></header>
      {error && <div className="staff-alert"><span>{error}</span><button onClick={() => setError("")}><X size={16} /></button></div>}
      {notice && <div className="staff-alert staff-success"><span>{notice}</span><button onClick={() => setNotice("")}><X size={16} /></button></div>}
      {tab === "calendar" && shifts.some((shift) => shift.approval_status === "pending") && <section className="extra-approval-panel"><div><p className="admin-kicker">Da verificare</p><h2>Richieste ore extra</h2></div>{shifts.filter((shift) => shift.approval_status === "pending").map((shift) => { const employee=employeeMap.get(shift.employee_id); return <article key={shift.id}><span><strong>{employee?.first_name} {employee?.last_name}</strong><small>{labelDate(shift.shift_date)} · {shift.start_time.slice(0,5)}–{shift.end_time.slice(0,5)}</small></span><div><button className="admin-action admin-action-secondary" onClick={()=>{const data=new FormData();data.set("id",String(shift.id));data.set("decision","rejected");run(reviewExtraRequest,data,()=>{})}}>Rifiuta</button><button className="admin-action admin-action-primary" onClick={()=>{const data=new FormData();data.set("id",String(shift.id));data.set("decision","approved");run(reviewExtraRequest,data,()=>{})}}>Approva</button></div></article>})}</section>}

      {tab === "calendar" ? <>
        <div className={`schedule-focus${expanded ? " is-expanded" : ""}`} role={expanded ? "dialog" : undefined} aria-modal={expanded ? true : undefined} aria-label={expanded ? "Pianificazione turni ampliata" : undefined}>
        {shiftRequests.length > 0 && <section className="calendar-request-strip"><div><strong>{shiftRequests.length} {shiftRequests.length===1?"richiesta da verificare":"richieste da verificare"}</strong><small>Seleziona l’evento evidenziato per controllare la variazione.</small></div><div>{shiftRequests.map(request=>{const employee=employeeMap.get(request.employee_id);return <button key={request.id} onClick={()=>setRequestReview(request)}><i/><span><strong>{employee?.first_name} · {request.request_type==="add_extra"?"Nuove ore":"Modifica turno"}</strong><small>{labelDate(request.proposed_date)} · {request.proposed_start_time.slice(0,5)}–{request.proposed_end_time.slice(0,5)}</small></span></button>})}</div></section>}
        {requestReview && <div className="admin-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget&&!pending)setRequestReview(null)}}><section className="admin-modal request-review-modal"><button className="modal-close" onClick={()=>setRequestReview(null)}><X/></button><p className="admin-kicker">Richiesta dipendente</p><h2>{requestReview.request_type==="add_extra"?"Nuove ore extra":"Modifica del turno"}</h2><div className="request-employee"><strong>{employeeMap.get(requestReview.employee_id)?.first_name} {employeeMap.get(requestReview.employee_id)?.last_name}</strong>{requestReview.notes&&<small>{requestReview.notes}</small>}</div>{requestReview.request_type==="change_shift"&&<div className="request-comparison"><article><small>Turno attuale</small><strong>{requestReview.original_date&&labelDate(requestReview.original_date)}</strong><span>{requestReview.original_start_time?.slice(0,5)}–{requestReview.original_end_time?.slice(0,5)}</span></article><b>→</b><article className="proposed"><small>Modifica richiesta</small><strong>{labelDate(requestReview.proposed_date)}</strong><span>{requestReview.proposed_start_time.slice(0,5)}–{requestReview.proposed_end_time.slice(0,5)}</span></article></div>}{requestReview.request_type==="add_extra"&&<div className="request-new-time"><small>Evento da aggiungere</small><strong>{labelDate(requestReview.proposed_date)} · {requestReview.proposed_start_time.slice(0,5)}–{requestReview.proposed_end_time.slice(0,5)}</strong></div>}<div className="modal-actions"><button className="admin-action admin-action-secondary" disabled={pending} onClick={()=>{const data=new FormData();data.set("id",String(requestReview.id));data.set("decision","rejected");run(reviewShiftChangeRequest,data,()=>setRequestReview(null))}}>Rifiuta</button><button className="admin-action admin-action-primary" disabled={pending} onClick={()=>{const data=new FormData();data.set("id",String(requestReview.id));data.set("decision","approved");run(reviewShiftChangeRequest,data,()=>setRequestReview(null))}}>{pending?"Applicazione…":"Approva e applica"}</button></div></section></div>}
        <section className="schedule-print-header"><div><p className="admin-kicker">ORGANIZZAZIONE</p><h1>SCHEDULAZIONE TURNI</h1></div><Image src="/Logo_sfondo_bianco.png" alt="Il Caffè delle Valli" width={2843} height={820} priority /></section>
        <section className="schedule-toolbar">
          <div className="week-navigation"><Link href={`/admin/dipendenti?week=${addDays(weekStart, -7)}${expanded ? "&focus=1" : ""}`} aria-label="Settimana precedente"><ChevronLeft /></Link><div><small>Settimana</small><strong>{labelDate(weekStart)} – {labelDate(addDays(weekStart, 6))}</strong></div><Link href={`/admin/dipendenti?week=${addDays(weekStart, 7)}${expanded ? "&focus=1" : ""}`} aria-label="Settimana successiva"><ChevronRight /></Link></div>
          <div className="schedule-actions"><button onClick={() => { setSourceWeek(weekStart); setWeekOperation("duplicate"); }}><Copy size={16} /> Duplica</button><button className="schedule-danger" onClick={() => setWeekOperation("clear")}><Trash2 size={16} /> Svuota</button><button onClick={() => window.print()}><Printer size={16} /> Stampa / PDF</button><button className="schedule-email-action" onClick={() => { if (!mailCandidates.length) { setError("Nessun dipendente con email e almeno un’ora approvata nella settimana."); return; } setMailRecipients(mailCandidates.map(({ employee }) => employee.id)); setMailOpen(true); }}><Mail size={16} /> Invia email</button><button onClick={whatsapp}><MessageCircle size={16} /> WhatsApp</button><button className="schedule-expand" onClick={() => setExpanded(value => !value)} aria-label={expanded ? "Chiudi vista ampliata" : "Apri vista ampliata"}>{expanded ? <Minimize2 size={16} /> : <Expand size={16} />}{expanded ? "Riduci" : "Espandi"}</button></div>
        </section>
        <section className="share-filter"><div><Download size={17} /><span>Includi nell’esportazione:</span></div><div className="share-employees">{employees.filter((employee) => employee.is_active).map((employee) => <label key={employee.id}><input type="checkbox" checked={selected.includes(employee.id)} onChange={() => setSelected((current) => current.includes(employee.id) ? current.filter((id) => id !== employee.id) : [...current, employee.id])} /><i style={{ background: employee.color }} />{employee.first_name}</label>)}</div></section>
        <div className="schedule-layout">
          <aside className="schedule-hours" aria-hidden="true">{Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, index) => <span style={{ top: index * HOUR_HEIGHT, "--print-top": `${index * 35}px` } as CSSProperties} key={index}>{String(START_HOUR + index).padStart(2, "0")}:00</span>)}</aside>
          <section className="week-calendar">{days.map((day) => {
            const arranged = arrangeShifts(calendarShifts.filter((shift) => shift.shift_date === day.date && selected.includes(shift.employee_id)));
            const mobileRows = Math.max(1, ...arranged.map(({ lane }) => lane + 1));
            return <article className="calendar-day" key={day.date}><header><div><strong>{day.name}</strong><span>{labelDate(day.date)}</span></div><button onClick={() => newShift(day.date)} aria-label={`Aggiungi turno ${day.name}`}><Plus size={17} /></button></header><div className="day-timeline" style={{ height: (END_HOUR - START_HOUR) * HOUR_HEIGHT, "--mobile-rows": mobileRows } as CSSProperties} onPointerDown={(event) => beginDrag(event, day.date)} onPointerUp={(event) => endDrag(event, day.date)}><div className="mobile-time-axis">{Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, index) => START_HOUR + index).map((hour) => <span style={{ left: `${((hour - START_HOUR) / (END_HOUR - START_HOUR)) * 100}%` }} key={hour}>{String(hour).padStart(2, "0")}</span>)}</div>{Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, index) => <i className="mobile-hour-line" style={{ left: `${(index / (END_HOUR - START_HOUR)) * 100}%` }} key={`mobile-${index}`} />)}{Array.from({ length: END_HOUR - START_HOUR }, (_, index) => <i className="hour-line" style={{ top: index * HOUR_HEIGHT, "--print-top": `${index * 35}px` } as CSSProperties} key={index} />)}{arranged.map(({ shift, lane, laneCount }) => { const employee = employeeMap.get(shift.employee_id); const start = minutes(shift.start_time); const end = minutes(shift.end_time); const top = ((start - START_HOUR * 60) / 60) * HOUR_HEIGHT; const height = Math.max(34, ((end - start) / 60) * HOUR_HEIGHT); const horizontalLeft = `calc(${(lane / laneCount) * 100}% + .25rem)`; const horizontalWidth = `calc(${100 / laneCount}% - .5rem)`; const categoryColor = ENTRY_COLORS[shift.entry_type] || employee?.color; const style: ShiftCardStyle = { top, height, left: horizontalLeft, width: horizontalWidth, borderColor: categoryColor, background: `${categoryColor}18`, "--mobile-left": `${((start - START_HOUR * 60) / ((END_HOUR - START_HOUR) * 60)) * 100}%`, "--mobile-width": `${((end - start) / ((END_HOUR - START_HOUR) * 60)) * 100}%`, "--mobile-row": lane, "--print-top": `${((start - START_HOUR * 60) / 60) * 35}px`, "--print-height": `${Math.max(24, ((end - start) / 60) * 35)}px`, "--print-left": horizontalLeft, "--print-width": horizontalWidth, "--screen-top": `${top}px`, "--screen-height": `${height}px`, "--screen-left": horizontalLeft, "--screen-width": horizontalWidth }; return <button className={`shift-card shift-type-${shift.entry_type}${laneCount > 1 ? " shift-card-compact" : ""}`} style={style} key={shift.id} title={`${employee?.first_name ?? "Dipendente"} · ${shift.start_time.slice(0, 5)}–${shift.end_time.slice(0, 5)}`} onPointerDown={(event) => event.stopPropagation()} onClick={() => editShift(shift)}>{shift.entry_type !== "work" && <em>{ENTRY_LABELS[shift.entry_type]}</em>}<strong>{employee?.first_name}</strong><span>{shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}</span></button>; })}</div></article>;
          })}</section>
        </div>
        </div>
        <section className="hours-recap"><div className="recap-heading"><p className="admin-kicker">Riepilogo</p><h2>Ore della settimana</h2></div><div className="recap-grid">{totals.filter(({ employee }) => selected.includes(employee.id)).map(({ employee, hours, regularHours, extraHours }) => <article key={employee.id}><i style={{ background: employee.color }} /><div><strong>{employee.first_name} {employee.last_name}</strong><small className="recap-hours-split"><b>Turno normale {hoursLabel(regularHours)}</b><b className="is-extra">Extra {hoursLabel(extraHours)}</b></small><small>{employee.weekly_contract_hours ? `Contratto ${hoursLabel(Number(employee.weekly_contract_hours))}` : "Ore contrattuali non indicate"}</small></div><span>{hoursLabel(hours)}</span></article>)}</div></section>
        <section className="payroll-export"><span className="payroll-icon"><FileSpreadsheet /></span><div><p className="admin-kicker">Studio paghe</p><h2>Recap mensile</h2><p>Genera il riepilogo del mese per i dipendenti selezionati, pronto in PDF o CSV.</p></div><label><span>Mese</span><input type="month" value={reportMonth} onChange={(event) => setReportMonth(event.target.value)} /></label><label><span>Ore EXTRA</span><select value={reportIncludesExtra?"include":"exclude"} onChange={(event)=>setReportIncludesExtra(event.target.value==="include")}><option value="exclude">Escludi dal report</option><option value="include">Includi e riepiloga</option></select></label><Link className="admin-action admin-action-primary" href={`/admin/dipendenti/report?month=${reportMonth}&employees=${selected.join(",")}&include_extra=${reportIncludesExtra?"1":"0"}`} target="_blank"><CalendarDays size={16} /> Apri report</Link></section>
        <section className="shift-rebalance-tool"><span><Sparkles/></span><div><p className="admin-kicker">Controllo contrattuale</p><h2>Riordina ore normali ed EXTRA</h2><p>Genera una proposta mensile senza modificare il calendario. Le ore totali restano invariate.</p></div><button className="admin-action admin-action-primary admin-action-create" onClick={()=>setRebalanceOpen(true)}><Sparkles size={16}/><span>Avvia analisi</span></button></section>
        <section className="shift-rebalance-tool intermittent-report-tool"><span><FileOutput/></span><div><p className="admin-kicker">Lavoro intermittente</p><h2>Genera comunicazione UNI Intermittenti</h2><p>Compila il PDF dai turni dei dipendenti a chiamata e archivia automaticamente gli XML su Google Drive.</p></div><button className="admin-action admin-action-primary admin-action-create" onClick={()=>{setIntermittentStatus(null);setIntermittentArtifact(null);setIntermittentEmailStatus(null);setIntermittentOpen(true)}}><FileOutput size={16}/><span>Compila modulo</span></button></section>
      </> : <EmployeeDirectory employees={employees} onOpen={(employee) => router.push(`/admin/dipendenti/${employee.id}`)} />}

      {draft && <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDraft(null); }}><section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="shift-title"><button className="modal-close" onClick={() => setDraft(null)}><X /></button><p className="admin-kicker">Calendario</p><h2 id="shift-title">{draft.id ? "Modifica evento" : "Nuovo evento"}</h2><form onSubmit={(event) => { event.preventDefault(); run(draft.id ? updateShift : createShift, new FormData(event.currentTarget), () => setDraft(null)); }} className="admin-edit-grid"><input type="hidden" name="id" value={draft.id ?? ""} /><label className="admin-field"><span>Dipendente</span><select name="employee_id" defaultValue={draft.employeeId}>{employees.filter((employee) => employee.is_active || employee.id === draft.employeeId).map((employee) => <option value={employee.id} key={employee.id}>{employee.first_name} {employee.last_name}</option>)}</select></label><label className="admin-field"><span>Tipologia</span><select name="entry_type" value={draft.entryType} onChange={(event) => setDraft((current) => current ? { ...current, entryType: event.target.value as EntryType } : current)}><option value="work">Turno di lavoro</option><option value="extra">Ore EXTRA</option><option value="rol">ROL</option><option value="holiday">Ferie a ore</option><option value="sick">Malattia</option></select></label><label className="admin-field"><span>Giorno</span><input name="shift_date" type="date" defaultValue={draft.date} required /></label><label className="admin-field"><span>Pausa (minuti)</span><input name="break_minutes" type="number" min="0" step="5" defaultValue={(draft.entryType === "work" || draft.entryType === "extra") ? draft.breakMinutes : 0} disabled={draft.entryType !== "work" && draft.entryType !== "extra"} required /></label><label className="admin-field"><span>Inizio</span><input name="start_time" type="time" step="900" defaultValue={draft.start} required /></label><label className="admin-field"><span>Fine</span><input name="end_time" type="time" step="900" defaultValue={draft.end} required /></label>{(draft.entryType === "work" || draft.entryType === "extra") && <><label className="admin-field"><span>Inizio effettivo (opzionale)</span><input name="actual_start_time" type="time" step="300" defaultValue={draft.actualStart} /></label><label className="admin-field"><span>Fine effettiva (opzionale)</span><input name="actual_end_time" type="time" step="300" defaultValue={draft.actualEnd} /></label></>}<label className="admin-field admin-field-wide"><span>Note</span><textarea name="notes" defaultValue={draft.notes} rows={2} /></label><div className="modal-actions admin-field-wide">{draft.id && <button type="button" className="admin-action admin-action-danger" disabled={pending} onClick={() => { if (!confirm("Eliminare questo evento?")) return; const data = new FormData(); data.set("id", String(draft.id)); run(deleteShift, data, () => setDraft(null)); }}>Elimina</button>}<button className="admin-action admin-action-primary" disabled={pending}>{pending ? "Salvataggio…" : "Salva evento"}</button></div></form></section></div>}
      {weekOperation && <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) setWeekOperation(null); }}><section className="admin-modal week-operation-modal" role="dialog" aria-modal="true" aria-labelledby="week-operation-title"><button className="modal-close" disabled={pending} onClick={() => setWeekOperation(null)}><X /></button><span className={`week-operation-icon ${weekOperation === "clear" ? "danger" : ""}`}>{weekOperation === "duplicate" ? <Copy /> : <Trash2 />}</span><p className="admin-kicker">Pianificazione settimanale</p><h2 id="week-operation-title">{weekOperation === "duplicate" ? "Duplica i turni" : "Svuota la settimana"}</h2>{weekOperation === "duplicate" ? <><p className="week-operation-intro">Scegli una delle ultime quattro pianificazioni. Tutti i turni verranno copiati nella settimana successiva a quella visualizzata.</p><label className="admin-field week-source-field"><span>Settimana da copiare</span><select value={sourceWeek} onChange={(event) => setSourceWeek(event.target.value)}>{sourceWeeks.map((value) => <option value={value} key={value}>{labelDate(value)} – {labelDate(addDays(value, 6))}</option>)}</select></label><div className="week-operation-summary"><span>Destinazione</span><strong>{labelDate(nextWeek)} – {labelDate(addDays(nextWeek, 6))}</strong><small>Gli orari effettivi non vengono copiati.</small></div></> : <><p className="week-operation-intro">Stai per eliminare tutti i turni presenti nella settimana visualizzata.</p><div className="week-operation-summary danger"><span>Settimana da svuotare</span><strong>{labelDate(weekStart)} – {labelDate(addDays(weekStart, 6))}</strong><small>{shifts.length} {shifts.length === 1 ? "evento verrà eliminato" : "eventi verranno eliminati"}.</small></div></>}<div className="modal-actions"><button type="button" className="admin-action admin-action-secondary" disabled={pending} onClick={() => setWeekOperation(null)}>Annulla</button><button type="button" className={`admin-action ${weekOperation === "clear" ? "admin-action-danger" : "admin-action-primary"}`} disabled={pending || (weekOperation === "clear" && shifts.length === 0)} onClick={() => { const data = new FormData(); if (weekOperation === "duplicate") { data.set("source_week", sourceWeek); data.set("target_week", nextWeek); run(duplicateWeek, data, () => { setWeekOperation(null); router.push(`/admin/dipendenti?week=${nextWeek}`); }); } else { data.set("week", weekStart); run(clearWeek, data, () => setWeekOperation(null)); } }}>{pending ? "Operazione in corso…" : weekOperation === "duplicate" ? "Conferma duplicazione" : "Conferma eliminazione"}</button></div></section></div>}
      {mailOpen && <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending && !mailSending) setMailOpen(false); }}><section className="admin-modal schedule-mail-modal" role="dialog" aria-modal="true" aria-labelledby="schedule-mail-title"><button className="modal-close" disabled={pending||mailSending} onClick={() => setMailOpen(false)}><X /></button><span className="week-operation-icon"><Mail /></span><p className="admin-kicker">Condivisione calendario</p><h2 id="schedule-mail-title">Invia i turni via email</h2><p className="week-operation-intro">Ogni dipendente riceverà un riepilogo e il PDF dei propri turni. Gli amministratori riceveranno invece il calendario completo.</p><div className="schedule-mail-recipients">{mailCandidates.map(({ employee, hours, isAdmin }) => <label key={employee.id}><input type="checkbox" checked={mailRecipients.includes(employee.id)} onChange={() => setMailRecipients(current => current.includes(employee.id) ? current.filter(id => id !== employee.id) : [...current, employee.id])}/><i style={{background:employee.color}}/><span><strong>{employee.first_name} {employee.last_name}{isAdmin&&<em>Admin · calendario completo</em>}</strong><small>{employee.email} · {hoursLabel(hours)}</small></span></label>)}</div><div className="schedule-mail-summary"><span>Destinatari selezionati</span><strong>{mailRecipients.length}</strong><small>Settimana {labelDate(weekStart)} – {labelDate(addDays(weekStart,6))}</small></div><div className="modal-actions"><button type="button" className="admin-action admin-action-secondary" disabled={pending||mailSending} onClick={() => setMailOpen(false)}>Annulla</button><button type="button" className="admin-action admin-action-primary schedule-mail-send" disabled={pending||mailSending||!mailRecipients.length} onClick={sendSelectedSchedules}>{mailSending?"Preparazione e invio…":<><Send size={16}/><span>Conferma e invia</span></>}</button></div></section></div>}
      {rebalanceOpen&&<div className="admin-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget&&!rebalanceBusy)setRebalanceOpen(false)}}><section className="admin-modal shift-rebalance-start" role="dialog" aria-modal="true"><button className="modal-close" disabled={rebalanceBusy} onClick={()=>setRebalanceOpen(false)}><X/></button><span className="week-operation-icon"><Sparkles/></span><p className="admin-kicker">Riordino contrattuale</p><h2>Prepara la proposta</h2><p className="week-operation-intro">Seleziona mese e dipendenti. I contratti a chiamata sono esclusi: le loro ore restano sempre EXTRA.</p><label className="admin-field"><span>Mese da analizzare</span><input type="month" value={rebalanceMonth} onChange={event=>setRebalanceMonth(event.target.value)}/></label><div className="rebalance-select-actions"><button type="button" onClick={()=>setRebalanceEmployees(employees.filter(employee=>employee.is_active&&employee.contract_type!=="on_call").map(employee=>employee.id))}>Seleziona tutti</button><button type="button" onClick={()=>setRebalanceEmployees([])}>Deseleziona tutti</button></div><div className="rebalance-employee-list">{employees.filter(employee=>employee.contract_type!=="on_call").map(employee=><label key={employee.id}><input type="checkbox" checked={rebalanceEmployees.includes(employee.id)} onChange={()=>setRebalanceEmployees(current=>current.includes(employee.id)?current.filter(id=>id!==employee.id):[...current,employee.id])}/><i style={{background:employee.color}}/><span><strong>{employee.first_name} {employee.last_name}</strong><small>{contractTypeLabel(employee.contract_type)} · {employee.weekly_contract_hours?`${employee.weekly_contract_hours} ore/settimana`:"Ore contrattuali mancanti"}</small></span></label>)}</div><div className="modal-actions"><button className="admin-action admin-action-secondary" disabled={rebalanceBusy} onClick={()=>setRebalanceOpen(false)}>Annulla</button><button className="admin-action admin-action-primary admin-action-create" disabled={rebalanceBusy||!rebalanceEmployees.length} onClick={generateRebalance}><Sparkles size={16}/><span>{rebalanceBusy?"Analisi…":"Genera proposta"}</span></button></div></section></div>}
      {intermittentOpen&&<div className="admin-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget&&!intermittentBusy)setIntermittentOpen(false)}}>
        <section className="admin-modal intermittent-report-modal" role="dialog" aria-modal="true">
          <button className="modal-close" disabled={intermittentBusy} onClick={()=>setIntermittentOpen(false)}><X/></button><span className="week-operation-icon"><FileOutput/></span><p className="admin-kicker">Comunicazione obbligatoria</p><h2>UNI Intermittenti</h2><p className="week-operation-intro">Seleziona periodo e dipendenti. Saranno inserite soltanto le persone con almeno un’ora approvata; i giorni consecutivi verranno uniti.</p>
          <div className="intermittent-date-grid"><label className="admin-field"><span>Dal giorno</span><PeriodPicker mode="day" value={intermittentFrom} onChange={setIntermittentFrom} numericDay/></label><label className="admin-field"><span>Al giorno</span><PeriodPicker mode="day" value={intermittentTo} onChange={setIntermittentTo} numericDay/></label></div>
          <div className="intermittent-employee-heading"><strong>Dipendenti a chiamata</strong><span>{intermittentEmployees.length} selezionati</span><div><button type="button" onClick={()=>setIntermittentEmployees(employees.filter(employee=>employee.is_active&&employee.contract_type==="on_call").map(employee=>employee.id))}>Seleziona tutti</button><button type="button" onClick={()=>setIntermittentEmployees([])}>Deseleziona tutti</button></div></div>
          <div className="intermittent-employee-list">{employees.filter(employee=>employee.is_active&&employee.contract_type==="on_call").map(employee=><label key={employee.id}><input type="checkbox" checked={intermittentEmployees.includes(employee.id)} onChange={()=>setIntermittentEmployees(current=>current.includes(employee.id)?current.filter(id=>id!==employee.id):[...current,employee.id])}/><i style={{background:employee.color}}/><span><strong>{employee.first_name} {employee.last_name}</strong><small>{employee.tax_code&&employee.intermittent_communication_code?"Dati completi":"Codice fiscale o comunicazione da completare"}</small></span></label>)}{!employees.some(employee=>employee.is_active&&employee.contract_type==="on_call")&&<p>Nessun dipendente attivo con contratto a chiamata.</p>}</div>
          <div className="intermittent-info"><strong>Output automatico</strong><span>PDF compilato e XML salvati esclusivamente su Drive</span><span>Nessun file verrà scaricato sul dispositivo</span></div>
          {intermittentBusy&&<div className="intermittent-result loading"><span className="intermittent-spinner"/><div><strong>Generazione in corso</strong><p>Compilazione PDF, creazione XML e salvataggio su Google Drive…</p></div></div>}
          {intermittentStatus&&<div className={`intermittent-result ${intermittentStatus.type}`}><div><strong>{intermittentStatus.type==="success"?"Operazione completata":"Operazione non riuscita"}</strong><p>{intermittentStatus.message}</p></div>{intermittentStatus.folderUrl&&<a href={intermittentStatus.folderUrl} target="_blank" rel="noreferrer">Apri la cartella su Drive</a>}</div>}
          {intermittentArtifact&&<section className="intermittent-email-panel"><div><p className="admin-kicker">Invio telematico</p><h3>Invia PDF e XML via email</h3><p>I destinatari vengono salvati e riproposti alla prossima generazione.</p></div><label><span>Destinatari</span><textarea rows={3} value={intermittentRecipientText} onChange={event=>setIntermittentRecipientText(event.target.value)} placeholder={'ufficio@example.it\nconsulente@example.it'}/><small>Un indirizzo per riga oppure separato da virgola.</small></label>{intermittentEmailStatus&&<div className={`intermittent-email-feedback ${intermittentEmailStatus.type}`}>{intermittentEmailStatus.message}</div>}<button type="button" className="admin-action admin-action-primary intermittent-email-send" disabled={intermittentEmailBusy||!intermittentRecipientText.trim()} onClick={sendIntermittentEmail}><Send size={16}/><span>{intermittentEmailBusy?"Invio in corso…":"Invia documenti via email"}</span></button></section>}
          {intermittentArtifact&&<section className="intermittent-adjust-panel"><span><Sparkles/></span><div><p className="admin-kicker">Allineamento turni</p><h3>Sistema gli orari in base alle chiamate</h3><p>Prepara una proposta che converte fino a 2 ore EXTRA in turno normale per ciascun giorno comunicato, senza cambiare le ore totali.</p></div><button type="button" className="admin-action admin-action-primary" disabled={callAdjustmentBusy} onClick={prepareCallAdjustment}><Sparkles size={16}/><span>{callAdjustmentBusy?"Analisi in corso…":"Prepara la proposta"}</span></button></section>}
          <div className="modal-actions"><button className="admin-action admin-action-secondary" disabled={intermittentBusy} onClick={()=>setIntermittentOpen(false)}>{intermittentStatus?.type==="success"?"Chiudi":"Annulla"}</button><button className="admin-action admin-action-primary admin-action-create" disabled={intermittentBusy||!intermittentFrom||!intermittentTo||intermittentTo<intermittentFrom||!intermittentEmployees.length} onClick={generateIntermittentReport}><FileOutput size={16}/><span>{intermittentBusy?"Generazione…":intermittentStatus?.type==="success"?"Genera nuovamente":"Genera e archivia"}</span></button></div>
        </section>
      </div>}
      {rebalanceProposal&&<div className="admin-modal-backdrop rebalance-review-backdrop">
        <section className="rebalance-review" role="dialog" aria-modal="true">
          <header><div><p className="admin-kicker">Proposta non ancora applicata</p><h2>Riordino ore · {new Date(`${rebalanceProposal.month}-01T12:00:00Z`).toLocaleDateString("it-IT",{month:"long",year:"numeric",timeZone:"UTC"})}</h2><p>Controlla ogni variazione. Il calendario principale rimane invariato fino all’approvazione.</p></div><button className="modal-close" disabled={rebalanceBusy} onClick={()=>setRebalanceProposal(null)}><X/></button></header>
          {rebalanceProposal.warnings.length>0&&<div className="rebalance-warnings">{rebalanceProposal.warnings.map(warning=><p key={warning}>{warning}</p>)}</div>}
          <div className="rebalance-summary-grid">{rebalanceProposal.summaries.map(summary=><article key={`${summary.employeeId}-${summary.weekStart}`}><div><strong>{summary.employeeName}</strong><small>Settimana dal {employeeDate(summary.weekStart)} · contratto {hoursLabel(summary.contractHours)}</small></div><span><small>Totale invariato</small><b>{hoursLabel(summary.totalHours)}</b></span><span><small>Normali</small><b>{hoursLabel(summary.beforeRegular)} → {hoursLabel(summary.afterRegular)}</b></span><span className="extra"><small>EXTRA</small><b>{hoursLabel(summary.beforeExtra)} → {hoursLabel(summary.afterExtra)}</b></span></article>)}</div>
          <div className="rebalance-change-list">
            <div className="rebalance-change-head"><span>Dipendente e giorno</span><span>Turno attuale</span><span>Proposta</span></div>
            {rebalanceProposal.changes.map(change=><article key={change.shiftId}>
              <div><strong>{change.employeeName}</strong><small>{new Date(`${change.date}T12:00:00Z`).toLocaleDateString("it-IT",{weekday:"long",day:"2-digit",month:"short",timeZone:"UTC"})}</small></div>
              <div className={`rebalance-shift ${change.entryType}`}><em>{change.entryType==="work"?"NORMALE":"EXTRA"}</em><strong>{change.startTime}–{change.endTime}<small className="rebalance-duration">{rangeHoursLabel(change.startTime,change.endTime,change.breakMinutes)}</small></strong></div>
              <div className="rebalance-proposed-segments">{change.segments.map((segment,index)=><span className={segment.entryType} key={`${change.shiftId}-${index}`}><em>{segment.entryType==="work"?"NORMALE":"EXTRA"}</em><strong>{segment.startTime}–{segment.endTime}<small className="rebalance-duration">{rangeHoursLabel(segment.startTime,segment.endTime,segment.breakMinutes)}</small></strong></span>)}</div>
            </article>)}
            {!rebalanceProposal.changes.length&&<div className="rebalance-no-changes"><CheckCircle2/><strong>Nessuna modifica necessaria</strong><span>I turni rispettano già ore contrattuali e limite giornaliero.</span></div>}
          </div>
          <footer><button className="admin-action admin-action-secondary" disabled={rebalanceBusy} onClick={()=>setRebalanceProposal(null)}>Chiudi senza applicare</button><button className="admin-action admin-action-primary admin-action-create" disabled={rebalanceBusy||!rebalanceProposal.changes.length} onClick={approveRebalance}><CheckCircle2 size={16}/><span>{rebalanceBusy?"Applicazione…":"Approva e applica"}</span></button></footer>
        </section>
      </div>}
      {callAdjustment&&<div className="admin-modal-backdrop rebalance-review-backdrop">
        <section className="rebalance-review call-adjustment-review" role="dialog" aria-modal="true">
          <header><div><p className="admin-kicker">Proposta non ancora applicata</p><h2>Orari collegati alle chiamate</h2><p>Dal {employeeDate(callAdjustment.from)} al {employeeDate(callAdjustment.to)} · fino a 2 ore EXTRA convertite ogni giorno. Le ore totali restano invariate.</p></div><button className="modal-close" disabled={callAdjustmentBusy} onClick={()=>{setCallAdjustment(null);setCallAdjustmentError("")}}><X/></button></header>
          {callAdjustmentError&&<div className="rebalance-warnings call-adjustment-error"><p>{callAdjustmentError}</p></div>}
          {callAdjustment.warnings.length>0&&<div className="rebalance-warnings">{callAdjustment.warnings.map(warning=><p key={warning}>{warning}</p>)}</div>}
          <div className="rebalance-summary-grid">{callAdjustment.summaries.map(summary=><article key={`${summary.employeeId}-${summary.date}`}><div><strong>{summary.employeeName}</strong><small>{new Date(`${summary.date}T12:00:00Z`).toLocaleDateString("it-IT",{weekday:"long",day:"2-digit",month:"short",timeZone:"UTC"})} · convertite {hoursLabel(summary.convertedHours)}</small></div><span><small>Totale invariato</small><b>{hoursLabel(summary.totalHours)}</b></span><span><small>Normali</small><b>{hoursLabel(summary.beforeWork)} → {hoursLabel(summary.afterWork)}</b></span><span className="extra"><small>EXTRA</small><b>{hoursLabel(summary.beforeExtra)} → {hoursLabel(summary.afterExtra)}</b></span></article>)}</div>
          <div className="rebalance-change-list">
            <div className="rebalance-change-head"><span>Dipendente e giorno</span><span>Turno attuale</span><span>Proposta</span></div>
            {callAdjustment.changes.map(change=><article key={change.shiftId}><div><strong>{change.employeeName}</strong><small>{new Date(`${change.date}T12:00:00Z`).toLocaleDateString("it-IT",{weekday:"long",day:"2-digit",month:"short",timeZone:"UTC"})}</small></div><div className="rebalance-shift extra"><em>EXTRA</em><strong>{change.startTime}–{change.endTime}<small className="rebalance-duration">{rangeHoursLabel(change.startTime,change.endTime,change.breakMinutes)}</small></strong></div><div className="rebalance-proposed-segments">{change.segments.map((segment,index)=><span className={segment.entryType} key={`${change.shiftId}-${index}`}><em>{segment.entryType==="work"?"NORMALE":"EXTRA"}</em><strong>{segment.startTime}–{segment.endTime}<small className="rebalance-duration">{rangeHoursLabel(segment.startTime,segment.endTime,segment.breakMinutes)}</small></strong></span>)}</div></article>)}
            {!callAdjustment.changes.length&&<div className="rebalance-no-changes"><CheckCircle2/><strong>Nessuna modifica necessaria</strong><span>Nelle giornate comunicate non risultano ore EXTRA da convertire.</span></div>}
          </div>
          <footer><button className="admin-action admin-action-secondary" disabled={callAdjustmentBusy} onClick={()=>{setCallAdjustment(null);setCallAdjustmentError("")}}>Chiudi senza applicare</button><button className="admin-action admin-action-primary admin-action-create" disabled={callAdjustmentBusy||!callAdjustment.changes.length} onClick={approveCallAdjustment}><CheckCircle2 size={16}/><span>{callAdjustmentBusy?"Applicazione…":"Approva e applica"}</span></button></footer>
        </section>
      </div>}
      {employeeEditor && <EmployeeModal employee={employeeEditor === "new" ? null : employeeEditor} pending={pending} onClose={() => setEmployeeEditor(null)} onSave={(data) => run(employeeEditor === "new" ? createEmployee : updateEmployee, data, () => setEmployeeEditor(null))} />}
      {accountSettingsOpen&&<div className="admin-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget&&!pending)setAccountSettingsOpen(false)}}><section className="admin-modal admin-modal-wide employee-account-modal" role="dialog" aria-modal="true"><button className="modal-close" onClick={()=>setAccountSettingsOpen(false)}><X/></button><p className="admin-kicker">Accessi</p><h2>Associa account dipendenti</h2><p className="week-operation-intro">Collega ogni utenza alla relativa anagrafica. Un account può vedere soltanto i propri turni.</p><div className="employee-account-panel">{employeeAccounts.filter(account=>account.role==="employee").map(account=><form key={account.id} onSubmit={event=>{event.preventDefault();run(linkEmployeeAccount,new FormData(event.currentTarget),()=>{})}}><input type="hidden" name="account_id" value={account.id}/><span><strong>{account.display_name||account.email}</strong><small>{account.email}</small></span><select name="employee_id" defaultValue={account.employee_id??""}><option value="">Non associato</option>{employees.map(employee=><option key={employee.id} value={employee.id}>{employee.first_name} {employee.last_name}</option>)}</select><button className="admin-action admin-action-primary" disabled={pending}>Salva</button></form>)}{!employeeAccounts.some(account=>account.role==="employee")&&<p className="expense-empty">Nessun account dipendente disponibile.</p>}</div></section></div>}
    </main>
  );
}

function EmployeeDirectory({ employees, onOpen }: { employees: Employee[]; onOpen: (employee: Employee) => void }) {
  return <section className="employee-catalog">
    <div className="employee-catalog-overview">
      <div><p className="admin-kicker">Archivio del personale</p><h2>Anagrafiche dipendenti</h2><span>Seleziona una riga per consultare o modificare il profilo completo.</span></div>
      <div className="employee-catalog-stats"><article><small>Totale</small><strong>{employees.length}</strong></article><article><small>Attivi</small><strong>{employees.filter((employee) => employee.is_active).length}</strong></article><article><small>Complete</small><strong>{employees.filter((employee) => employee.tax_code && employee.iban).length}</strong></article></div>
    </div>
    <div className="employee-directory-wrap">
      <table className="employee-directory-table">
        <thead><tr><th>Dipendente</th><th>Stato</th><th>Mansione</th><th>Contatti</th><th>Contratto</th><th>Ore sett.</th><th>Anagrafica</th><th><span className="sr-only">Apri</span></th></tr></thead>
        <tbody>{employees.map((employee) => {
          const complete = Boolean(employee.tax_code && employee.iban);
          return <tr key={employee.id} className={employee.is_active ? "" : "employee-directory-inactive"} tabIndex={0} role="button" onClick={() => onOpen(employee)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(employee); } }}>
            <td><span className="employee-directory-person"><i style={{ background: `${employee.color}1f`, color: employee.color }}>{employee.first_name.charAt(0)}{employee.last_name.charAt(0)}</i><span><strong>{employee.first_name} {employee.last_name}</strong><small>#{employee.id} · {employee.role_title}</small></span></span></td>
            <td><span className={`employee-directory-status ${employee.is_active ? "active" : "inactive"}`}>{employee.is_active ? "Attivo" : "Non attivo"}</span></td>
            <td><strong>{employee.role_title}</strong><small>{contractTypeLabel(employee.contract_type)} · {employee.contract_level || "livello non indicato"}</small></td>
            <td><strong>{employee.email || "Email non indicata"}</strong><small>{employee.phone || "Telefono non indicato"}</small></td>
            <td><strong>{employee.contract_start ? employeeDate(employee.contract_start) : "Non indicato"}</strong><small>{employee.contract_end ? `fino al ${employeeDate(employee.contract_end)}` : employee.contract_start ? "Tempo indeterminato" : "Date mancanti"}</small></td>
            <td><strong>{employee.weekly_contract_hours ? hoursLabel(Number(employee.weekly_contract_hours)) : "—"}</strong></td>
            <td><span className={`employee-profile-completeness ${complete ? "complete" : "incomplete"}`}>{complete ? "Completa" : "Da completare"}</span></td>
            <td><ChevronRight size={17} /></td>
          </tr>;
        })}</tbody>
      </table>
      {!employees.length && <p className="expense-empty">Nessun dipendente presente.</p>}
    </div>
  </section>;
}

function EmployeeModal({ employee, pending, onClose, onSave }: { employee: Employee | null; pending: boolean; onClose: () => void; onSave: (data: FormData) => void }) {
  return <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="admin-modal admin-modal-wide employee-profile-modal" role="dialog" aria-modal="true">
      <button className="modal-close" onClick={onClose}><X /></button>
      <p className="admin-kicker">Gestione del personale</p>
      <h2>{employee ? "Modifica anagrafica" : "Nuovo dipendente"}</h2>
      <form className="admin-edit-grid employee-profile-form" onSubmit={(event) => { event.preventDefault(); onSave(new FormData(event.currentTarget)); }}>
        <input type="hidden" name="id" value={employee?.id ?? ""} />
        <div className="employee-form-section admin-field-wide"><span>01</span><div><strong>Dati personali</strong><small>Identità e recapiti del dipendente</small></div></div>
        <label className="admin-field"><span>Nome</span><input name="first_name" autoComplete="given-name" defaultValue={employee?.first_name ?? ""} required /></label>
        <label className="admin-field"><span>Cognome</span><input name="last_name" autoComplete="family-name" defaultValue={employee?.last_name ?? ""} /></label>
        <label className="admin-field"><span>Codice fiscale</span><input name="tax_code" autoCapitalize="characters" spellCheck={false} maxLength={16} defaultValue={employee?.tax_code ?? ""} placeholder="RSSMRA80A01H501U" /></label>
        <label className="admin-field"><span>Data di nascita</span><input name="birth_date" type="date" defaultValue={employee?.birth_date ?? ""} /></label>
        <label className="admin-field"><span>Telefono</span><input name="phone" type="tel" autoComplete="tel" defaultValue={employee?.phone ?? ""} /></label>
        <label className="admin-field"><span>Email</span><input name="email" type="email" autoComplete="email" defaultValue={employee?.email ?? ""} /></label>
        <label className="admin-field admin-field-wide"><span>Indirizzo di residenza</span><input name="residence_address" autoComplete="street-address" defaultValue={employee?.residence_address ?? ""} placeholder="Via, numero civico, CAP e comune" /></label>

        <div className="employee-form-section admin-field-wide"><span>02</span><div><strong>Rapporto di lavoro</strong><small>Mansione, contratto e trattamento economico</small></div></div>
        <label className="admin-field"><span>Ruolo / mansione</span><input name="role_title" defaultValue={employee?.role_title ?? "Collaboratore"} required /></label>
        <label className="admin-field"><span>Livello contrattuale</span><input name="contract_level" defaultValue={employee?.contract_level ?? ""} placeholder="Es. 4° livello" /></label>
        <label className="admin-field admin-field-wide"><span>Tipo di contratto</span><select name="contract_type" defaultValue={employee?.contract_type ?? "indefinite"}><option value="indefinite">Tempo indeterminato</option><option value="fixed_term">Tempo determinato</option><option value="on_call">A chiamata</option></select></label>
        <label className="admin-field admin-field-wide"><span>Codice comunicazione UNILAV</span><input name="intermittent_communication_code" maxLength={40} defaultValue={employee?.intermittent_communication_code ?? ""} placeholder="Richiesto per i contratti a chiamata" /></label>
        <label className="admin-field"><span>Data assunzione</span><input name="hire_date" type="date" defaultValue={employee?.hire_date ?? ""} /></label>
        <label className="admin-field"><span>Ore settimanali</span><input name="weekly_contract_hours" type="number" min="0" max="168" step="0.5" defaultValue={employee?.weekly_contract_hours ?? ""} /></label>
        <label className="admin-field"><span>Inizio contratto</span><input name="contract_start" type="date" defaultValue={employee?.contract_start ?? employee?.hire_date ?? ""} /></label>
        <label className="admin-field"><span>Fine contratto <small>(facoltativa)</small></span><input name="contract_end" type="date" defaultValue={employee?.contract_end ?? ""} /></label>
        <label className="admin-field"><span>RAL (€)</span><input name="ral" type="text" inputMode="decimal" defaultValue={employee?.ral_cents==null?"":(employee.ral_cents/100).toFixed(2)} placeholder="Importo annuo lordo" /></label>
        <label className="admin-field"><span>Colore calendario</span><input name="color" type="color" defaultValue={employee?.color ?? "#E8650A"} /></label>

        <div className="employee-form-section admin-field-wide"><span>03</span><div><strong>Dati amministrativi</strong><small>Coordinate di pagamento e contatto di emergenza</small></div></div>
        <label className="admin-field admin-field-wide"><span>IBAN</span><input name="iban" autoCapitalize="characters" spellCheck={false} defaultValue={employee?.iban ?? ""} placeholder="IT00 A000 0000 0000 0000 0000 000" /></label>
        <label className="admin-field"><span>Contatto di emergenza</span><input name="emergency_contact_name" defaultValue={employee?.emergency_contact_name ?? ""} placeholder="Nome e cognome" /></label>
        <label className="admin-field"><span>Telefono emergenza</span><input name="emergency_contact_phone" type="tel" defaultValue={employee?.emergency_contact_phone ?? ""} /></label>
        <label className="admin-field admin-field-wide"><span>Note interne</span><textarea name="notes" rows={3} defaultValue={employee?.notes ?? ""} /></label>
        {employee && <label className="admin-check admin-field-wide employee-active-check"><input name="is_active" type="checkbox" defaultChecked={employee.is_active} /><span><strong>Dipendente attivo</strong><small>Le anagrafiche non attive restano disponibili nello storico.</small></span></label>}
        <div className="modal-actions admin-field-wide"><button type="button" className="admin-action admin-action-secondary" onClick={onClose}>Annulla</button><button className="admin-action admin-action-primary" disabled={pending}>{pending ? "Salvataggio…" : "Salva dipendente"}</button></div>
      </form>
    </section>
  </div>;
}
