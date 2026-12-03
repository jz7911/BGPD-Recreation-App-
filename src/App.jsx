import React, { useState, useEffect, useCallback, useMemo } from "react";
import { supabase } from "./supabase.js";

// ─── Constants ────────────────────────────────────────────────────────────────
const AREAS = ["Adult General","Adult Sports","Aquatics","Camps","Clubhouse","Dance","Early Childhood","Fitness","Golf Dome","Museum","Performing Arts","Rentals","Seniors","Special Events","Youth General","Youth Sports","Other"];
const SEASONS = ["Spring","Summer","Fall","Winter","All Year"];
/* inject no-spinner CSS */
if(typeof document!=="undefined"){const s=document.createElement("style");s.textContent="input[type=number]::-webkit-inner-spin-button,input[type=number]::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}input[type=number]{-moz-appearance:textfield}";document.head.appendChild(s);}
// Fiscal years offered everywhere (May 1 start).  Runs from 24-25 through three years
// past the current fiscal year, so new years appear on their own each May.
const YEARS = (()=>{
  const now=new Date(); const fyStart=now.getMonth()>=4?now.getFullYear():now.getFullYear()-1;
  const out=[]; for(let y=2024;y<=fyStart+3;y++) out.push(`${String(y).slice(-2)}-${String(y+1).slice(-2)}`);
  return out;
})();
const YEAR_DISPLAY = {"24-25":"FY 24-25","25-26":"FY 25-26","26-27":"FY 26-27","27-28":"FY 27-28","28-29":"FY 28-29","29-30":"FY 29-30"};

// Convert FY string or 4-digit year → calendar year number for sorting
function toCalYear(year) {
  if (!year) return 0;
  const s = String(year).trim();
  if (/^\d{4}$/.test(s)) return parseInt(s);
  // "25-26" → 2025
  const m = s.match(/^(\d{2})-\d{2}$/);
  if (m) return 2000 + parseInt(m[1]);
  return parseInt(s) || 0;
}

// Convert stored year value to FY string (e.g. "2025" → "25-26", "25-26" → "25-26")
function toFY(year) {
  if (!year) return "";
  const s = String(year).trim();
  // Already in FY format
  if (/^\d{2}-\d{2}$/.test(s)) return s;
  // 4-digit year: fiscal year starts in May, so 2025 → "25-26"
  const n = parseInt(s);
  if (!isNaN(n) && n > 2000) {
    const y1 = String(n).slice(2);
    const y2 = String(n + 1).slice(2);
    return `${y1}-${y2}`;
  }
  return s;
}

const CLASSIFICATIONS = ["Community Driven","Revenue Driven","Both"];
const TRENDS = ["Growing","Stable","Declining","New"];
const SERVICE_CATEGORIES = [
  "Open Access","Community Events","Specialty Events","Beg./Intro. Activities",
  "Drop In Activities","Childcare Services","Intermediate/Adv. Activities",
  "Private/Semi-Private Activities","Specialized Activities","Rentals","Retail & Consumables",
];
const PROGRAM_TYPES = [
  {label:"Small Contractual Program", pct:0.005, hint:"Drop-ins, open access, and contractual classes run entirely by an outside instructor. Staff role is scheduling and contract only."},
  {label:"Large Contractual Program",  pct:0.01,  hint:"Multi-session contractual series (Karate, Chess, Fencing, Tennis). Staff monitors enrollment, communicates with contractor, handles complaints."},
  {label:"Drop-In Program",            pct:0.015, hint:"Open gym, open arts studio, drop-in museum visits. No registration pipeline. Staff manages scheduling and facility coordination only."},
  {label:"Small Event",                pct:0.025, hint:"Single-day community events under ~200 participants (Kite Fly, Canine Costume, Green Fair, Trick or Treat Trail). Moderate day-of coordination."},
  {label:"Small Program",              pct:0.03,  hint:"Short-run registered programs (4–8 weeks): fitness classes, beginner sports clinics, EC classes, youth enrichment. Staff manages registration and instructor."},
  {label:"Large Event",                pct:0.05,  hint:"High-attendance or revenue events (BG Days, Uniquely Us, Summer Concert Series, 5K, Boat Regatta, Senior Expo). Multi-week planning and day-of coordination."},
  {label:"Large Program",              pct:0.06,  hint:"Ongoing multi-session programs: swim lessons, advanced martial arts, dance, BG Singers, sports leagues, aquatics. Higher registration volume and instructor oversight."},
  {label:"League",                     pct:0.07,  hint:"Season-long competitive or recreational leagues (Flag Football, House League Basketball, Adult Softball, Soccer, Volleyball). Ongoing scheduling and facility management."},
  {label:"Camp",                       pct:0.09,  hint:"Day camps and specialty camps. High complexity: part-time staff management, licensing, safety, parent communication. Enter per curriculum group — not per week. Supervisors overseeing multiple camps: use Custom % for your full portfolio."},
  {label:"Production / Major Program", pct:0.10,  hint:"Preschool, Clubhouse, theater productions, Dance Company, Fitness Center operations. Year-round high-touch programs. Multi-site supervisors: use Custom % to reflect your full portfolio load."},
];
const ADMIN_OVERHEAD_RATE  = 0.1;
// ─── DISTRICT CONFIGURATION ───────────────────────────────────────────────────
// To deploy for a new district, update this object only.
// All district-specific values are derived from here.
const DISTRICT_CONFIG = {
  // Identity
  name:              "Buffalo Grove Park District",
  shortName:         "BGPD",
  abbreviation:      "BGPD",
  copyright:         "© Buffalo Grove Park District",
  reportPrefix:      "BGPD",          // used in CSV/report filenames

  // Branding
  primaryColor:      "#00A9CE",       // PMS 312 teal
  secondaryColor:    "#5C462B",       // PMS 462 brown
  fontFamily:        "'Nunito Sans', Arial, sans-serif",

  // Fiscal year: month FY starts (0=Jan, 4=May, 6=Jul)
  fyStartMonth:      4,               // May = month index 4

  // Financial assumptions
  ftAnnualSalary:    97700,           // FT staff fully-loaded annual salary
  adminOverheadRate: 0.10,            // 10% admin overhead on direct costs
  facilityCostPerHr: 3,              // internal facility charge per hour

  // Pricing rules
  feeStep:           5,               // resident fees end in 0 or 5 (registration software)
  oodRatio:          1.25,            // out of district = resident × 1.25 ...
  oodMaxPremium:     100,             // ... up to $100 more than resident
  rentalOodRatio:    1.50,            // rentals: out of district = resident × 1.50, no cap
  lowFillRate:       0.60,            // under this, a shortfall is a volume problem, not a price problem
  highFillRate:      0.85,            // over this with a waitlist, demand supports the increase
  feeApprovers:      ["joe zimmermann","erika strojinc"],  // who approves next year's fees (lower case names)
  feeReasonThreshold:0.10,            // a decided fee this far from the suggestion needs a board comment

  // Staff & access
  managerNames: [
    "admin","manager","joe zimmermann","erika strojinc","dan stanczak",
    "brian o'malley","chris eckert","chuck burgess","diana clayson","amanda busch"
  ],

  // Program areas (customize per district)
  areas: [
    "Adult General","Adult Sports","Aquatics","Camps","Clubhouse","Dance",
    "Early Childhood","Fitness","Golf Dome","Museum","Performing Arts",
    "Rentals","Seniors","Special Events","Youth General","Youth Sports","Other"
  ],
};

// ─── Derived constants — inlined to avoid minifier reordering issues ─────────
const FT_ANNUAL_SALARY     = 97700;
const FACILITY_COST_PER_HR = 3;
const MANAGER_NAMES        = ["admin","manager","joe zimmermann","erika strojinc","dan stanczak","brian o'malley","chris eckert","chuck burgess","diana clayson","amanda busch"];


// Service category cost recovery targets
const SVC_TARGET_MAP = {
  "Open Access":                       {min:0,    max:0,    label:"100% Subsidy",           expectSubsidy:true},
  "Community Events":                  {min:0,    max:0.2,  label:"80-100% Subsidy",         expectSubsidy:true},
  "Specialty Events":                  {min:0.95, max:1.05, label:"0-5% Subsidy",            expectSubsidy:false},
  "Beg./Intro. Activities":            {min:1.0,  max:1.05, label:"100% Cost Recovery",      expectSubsidy:false},
  "Drop In Activities":                {min:1.0,  max:1.05, label:"100-105% Cost Recovery",  expectSubsidy:false},
  "Childcare Services":                {min:1.1,  max:1.3,  label:"110-130% Cost Recovery",  expectSubsidy:false},
  "Intermediate/Adv. Activities":      {min:1.1,  max:1.3,  label:"110-130% Cost Recovery",  expectSubsidy:false},
  "Private/Semi-Private Activities":   {min:1.3,  max:1.5,  label:"130-150% Cost Recovery",  expectSubsidy:false},
  "Specialized Activities":            {min:1.3,  max:1.5,  label:"130-150% Cost Recovery",  expectSubsidy:false},
  "Rentals":                           {min:1.3,  max:1.5,  label:"130-150% Cost Recovery",  expectSubsidy:false},
  "Retail & Consumables":              {min:1.3,  max:1.5,  label:"130-150% Cost Recovery",  expectSubsidy:false},
};
function getSvcTarget(svc, cr) {
  const t = SVC_TARGET_MAP[svc]; if(!t) return null;
  const onTarget = t.expectSubsidy ? (cr <= t.max + 0.01) : (cr >= t.min);
  return {onTarget, label:t.label, min:t.min, max:t.max, expectSubsidy:t.expectSubsidy};
}
function getLastUsed(staffName) {
  try { return JSON.parse(localStorage.getItem("bgpd_lastused_"+staffName)||"{}"); } catch{return {};}
}
function saveLastUsed(staffName, patch) {
  try { const p=getLastUsed(staffName); localStorage.setItem("bgpd_lastused_"+staffName, JSON.stringify({...p,...patch})); } catch{}
}
// ─── DB columns ───────────────────────────────────────────────────────────────
const DB_FIELDS = [
  "id","created_at",
  "name","area","season","year","classification","service_category",
  "trend","nps","notes","staff_name","co_staff_name","co_staff_workload_pct","waitlist",
  "ant_capacity","ant_enrollment","ant_revenue","ant_revenue2","act_revenue2","revenue2_label","ant_revenue3","act_revenue3","revenue3_label",
  "ant_personnel","ant_commodities","ant_contractuals",
  "ant_other1","ant_other2","ant_facility_hours",
  "other1_label","other2_label",
  "ant_program_type","ant_custom_workload","ant_custom_type_label",
  "act_capacity","act_enrollment","act_revenue",
  "act_personnel","act_commodities","act_contractuals",
  "act_other1","act_other2","act_facility_hours",
  "act_program_type","act_custom_workload","act_custom_type_label",
  "decision_log",
  "is_archived",
  "fee",
  "nps_promoters","nps_passives","nps_detractors","nps_total",
  "fee_per_session","fee_ood","fee_next","fee_next_nonres","fee_contractual","fee_note","fee_basis","market_fee","market_note","fee_proposed_by","fee_proposed_at","fee_approved_by","fee_approved_at",
  "pricing_decision","pricing_target_fee","pricing_rationale","pricing_notes","pricing_subsidy","pricing_subsidy_amount",
  "is_umbrella","budget_mode","sub_programs","clubhouse_alloc","clubhouse_alloc_act",
  "ant_clubhouse_fee","act_clubhouse_fee",
  "peer_visible",
  "goal_type","goal_baseline","goal_note",
  "is_deleted","deleted_by","deleted_at",
];

function cleanForDB(p) {
  const out = {};
  for (const key of DB_FIELDS) { if (key in p) out[key] = p[key]; }
  return out;
}

// ─── Calculations ─────────────────────────────────────────────────────────────
// FY Config lookup — populated from Supabase fy_config table on load
let _fyConfig = {};
let _loadedOnce = false;   // set after the first successful fetch so refreshes never unmount the page
// mode "current" = the rates every screen uses today.
// mode "proposed" = the side by side preview a manager can turn on in Formula Config;
// each proposed value falls back to the current one when blank.
function getFyConfig(fy, mode="current") {
  const cfg = _fyConfig[fy] || {};
  const cur = {
    ftSalary:      cfg.ft_salary      || FT_ANNUAL_SALARY,
    facilityRate:  cfg.facility_rate  || FACILITY_COST_PER_HR,
    adminOverhead: cfg.admin_overhead || ADMIN_OVERHEAD_RATE,
    // Infrastructure reinvestment (capital) charge per facility hour — the 110% model's
    // "with capital" view.  0 until a manager sets it in Formula Config.
    capitalRate:   parseFloat(cfg.capital_rate_per_hr)||0,
    // When true, the capital charge is part of total cost, so CR, targets and
    // suggested fees all include it.  When false it is shown alongside only.
    capitalInTotal:!!cfg.capital_in_total,
    // Loaded cost per staff member replaces the default salary only when adopted
    useStaffCosts: !!cfg.use_staff_costs,
    compareEnabled:!!cfg.compare_enabled,
    // Fee increase policy: a fee never rises more than feeStepCap in one year, and a
    // program that cannot reach its target floor within feePhaseYears at that pace is
    // flagged for sunset review instead of being priced up.
    feePhaseYears: parseInt(cfg.fee_phase_years)>0 ? parseInt(cfg.fee_phase_years) : 5,
    feeStepCap:    (cfg.fee_step_cap!==null&&cfg.fee_step_cap!==undefined&&cfg.fee_step_cap!=="") ? parseFloat(cfg.fee_step_cap) : 0.15,
    // Staff growth requirement: each year a staff member needs growthGoalPoints of these, in any
    // mix: a new program that has run, or an earmarked program grown growthGoalPct or more
    // over its baseline.
    growthGoalPct:    (cfg.growth_goal_pct!==null&&cfg.growth_goal_pct!==undefined&&cfg.growth_goal_pct!=="") ? parseFloat(cfg.growth_goal_pct) : 0.20,
    growthGoalPoints: parseInt(cfg.growth_goal_points)>0 ? parseInt(cfg.growth_goal_points) : 2,
    // Growth bar scales with last year's enrollment: a small class must add a head count
    // (percent growth on a small base is noise), mid size programs need the steepest percent,
    // large programs the high growth standard of 20%.
    growthTiers: (t=>({smallMax:parseInt(t.smallMax)||20, smallAdd:parseInt(t.smallAdd)||10, midMax:parseInt(t.midMax)||75, midPct:parseFloat(t.midPct)||0.30, largePct:parseFloat(t.largePct)||0.20}))(cfg.growth_tiers&&typeof cfg.growth_tiers==="object"?cfg.growth_tiers:{}),
  };
  if (mode!=="proposed") return cur;
  const num = v => (v===null||v===undefined||v==="") ? null : parseFloat(v);
  return {
    ...cur,
    adminOverhead: num(cfg.proposed_admin_overhead) ?? cur.adminOverhead,
    facilityRate:  num(cfg.proposed_facility_rate)  ?? cur.facilityRate,
    capitalRate:   num(cfg.proposed_capital_rate_per_hr) ?? cur.capitalRate,
    capitalInTotal:true,
    useStaffCosts: cfg.proposed_use_staff_costs!==false,
    proposed:true,
  };
}
// Growth target for an earmarked program, by last year's size (see growthTiers in getFyConfig)
function growthTarget(baseline, cfg){ const b=parseInt(baseline)||0; if(b<=0) return 0; const t=cfg.growthTiers; if(b<t.smallMax) return b+t.smallAdd; if(b<=t.midMax) return Math.ceil(b*(1+t.midPct)); return Math.ceil(b*(1+t.largePct)); }
// The rule for a given size, in words
function growthRuleText(baseline, cfg){ const b=parseInt(baseline)||0; const t=cfg.growthTiers; if(b<t.smallMax) return `add at least ${t.smallAdd} people (under ${t.smallMax} last year)`; if(b<=t.midMax) return `${Math.round(t.midPct*100)}% or more (${t.smallMax} to ${t.midMax} last year)`; return `${Math.round(t.largePct*100)}% or more (over ${t.midMax} last year)`; }
function growthBarSummary(cfg){ const t=cfg.growthTiers; return `under ${t.smallMax}: add ${t.smallAdd} or more; ${t.smallMax} to ${t.midMax}: +${Math.round(t.midPct*100)}%; over ${t.midMax}: +${Math.round(t.largePct*100)}%`; }
// Loaded cost (salary + benefits) per FT staff member — populated from staff_costs on load.
// When a program's staff member has a record here, it replaces the district default salary.
let _staffCosts = {};
const staffKey = n => String(n||"").toLowerCase().trim();
function getStaffCost(name, fallback) {
  const r = _staffCosts[staffKey(name)];
  return r && parseFloat(r.loaded_cost) > 0 ? parseFloat(r.loaded_cost) : fallback;
}

// Umbrella programs: when the parent record has no actuals of its own, roll up the
// individual classes/sessions (sub_programs) so every screen sees the same actuals.
// Parent Incode figures always win when present — sessions are never added on top.
function sessionRollup(p){
  const all=Array.isArray(p?.sub_programs)?p.sub_programs:[];
  // Only sessions that have actually run count.  Staff set up placeholder rows for
  // future seasons (capacity filled in, nothing else) — those would drag fill rate down.
  const list=all.filter(r=>(parseInt(r.enrollment)||0)>0||(parseFloat(r.instructor_cost)||0)>0||(parseFloat(r.supplies_cost)||0)>0||(parseFloat(r.misc_revenue)||0)>0);
  if(!list.length) return null;
  return list.reduce((a,r)=>{
    const fee=parseFloat(r.fee)||0, enr=parseInt(r.enrollment)||0;
    const rev=(fee*enr)+(parseFloat(r.misc_revenue)||0);
    const split=parseFloat(r.contractor_split)||0;
    return {
      enrollment:a.enrollment+enr,
      capacity:a.capacity+(parseInt(r.capacity)||0),
      waitlist:a.waitlist+(parseInt(r.waitlist)||0),
      revenue:a.revenue+rev,
      personnel:a.personnel+(parseFloat(r.instructor_cost)||0),
      commodities:a.commodities+(parseFloat(r.supplies_cost)||0),
      contractuals:a.contractuals+(split>0?rev*(split/100):0),
      facility_hours:a.facility_hours+(parseFloat(r.facility_hours)||0),
    };
  },{enrollment:0,capacity:0,waitlist:0,revenue:0,personnel:0,commodities:0,contractuals:0,facility_hours:0});
}
function withUmbrellaActuals(p){
  if(!p||!p.is_umbrella) return p;
  const s=sessionRollup(p); if(!s) return p;
  const out={...p};
  if(!(p.act_enrollment>0)&&s.enrollment>0) out.act_enrollment=s.enrollment;
  if(!(p.act_capacity>0)&&s.capacity>0)     out.act_capacity=s.capacity;
  if(!(p.waitlist>0)&&s.waitlist>0)         out.waitlist=s.waitlist;
  const parentRev=(p.act_revenue||0)+(p.act_revenue2||0)+(p.act_revenue3||0);
  if(parentRev<=0&&s.revenue>0) out.act_revenue=s.revenue;
  const parentCost=(p.act_personnel||0)+(p.act_commodities||0)+(p.act_contractuals||0)+(p.act_other1||0)+(p.act_other2||0)+(p.act_clubhouse_fee||0);
  if(parentCost<=0&&(s.personnel+s.commodities+s.contractuals)>0){
    out.act_personnel=s.personnel; out.act_commodities=s.commodities; out.act_contractuals=s.contractuals;
  }
  if(!(p.act_facility_hours>0)&&s.facility_hours>0) out.act_facility_hours=s.facility_hours;
  return out;
}

function calcCR(p0, px, mode="current") {
  const p = px==="act_" ? withUmbrellaActuals(p0) : p0;
  const {ftSalary, facilityRate, adminOverhead, capitalRate, capitalInTotal, useStaffCosts} = getFyConfig(p.year, mode);
  const personnel    = p[px+"personnel"]      || 0;
  const commodities  = p[px+"commodities"]    || 0;
  const contractuals = p[px+"contractuals"]   || 0;
  const other1       = p[px+"other1"]         || 0;
  const other2       = p[px+"other2"]         || 0;
  const clubhouseFee = p[px+"clubhouse_fee"]  || 0;
  const facHrs       = p[px+"facility_hours"] || 0;
  const progType     = p[px+"program_type"]   || "";
  const customWL     = p[px+"custom_workload"]|| 0;
  const revenue      = (p[px+"revenue"]||0) + (p[px+"revenue2"]||0) + (p[px+"revenue3"]||0);
  const enrollment   = p[px+"enrollment"]     || 0;
  const capacity     = p[px+"capacity"]       || 0;
  // wlPct = total program workload % (cost is based on full program workload, split is just attribution)
  const wlPct = parseFloat(customWL) > 0
    ? parseFloat(customWL) / 100
    : progType && progType !== "Custom"
      ? (PROGRAM_TYPES.find(t => t.label === progType)?.pct || 0)
      : 0;
  const direct   = personnel + commodities + contractuals + other1 + other2 + clubhouseFee;
  const ao       = direct * adminOverhead;
  // FT staff: the program's workload % is split between primary and co-staff, each
  // costed at their own loaded cost when one is on file, else the district default.
  const coPct    = Math.min(wlPct, Math.max(0, (parseFloat(p.co_staff_workload_pct)||0)/100));
  const priPct   = wlPct - (p.co_staff_name ? coPct : 0);
  const priCost  = useStaffCosts ? getStaffCost(p.staff_name, ftSalary) : ftSalary;
  const coCost   = useStaffCosts ? getStaffCost(p.co_staff_name, ftSalary) : ftSalary;
  const ftStaff  = priCost * priPct + (p.co_staff_name ? coCost * coPct : 0);
  const facility = facilityRate * facHrs;
  const capital  = capitalRate * facHrs;
  const operating= direct + ao + ftStaff + facility;
  const total    = capitalInTotal ? operating + capital : operating;
  const totalWithCapital = operating + capital;
  return {
    direct, ao, ftStaff, facility, capital, operating, totalWithCapital, capitalInTotal,
    crPctOperating: operating > 0 ? revenue / operating : 0,
    crPctWithCapital: totalWithCapital > 0 ? revenue / totalWithCapital : 0,
    total, revenue,
    crPct:    total > 0 ? revenue / total : 0,
    subPct:   1 - (total > 0 ? revenue / total : 0),
    profit:   revenue - total,
    fillRate: capacity > 0 ? enrollment / capacity : 0,
    enrollment, capacity,
  };
}

function calcKPIs(p) {
  const a = calcCR(p, "ant_");
  const b = calcCR(p, "act_");
  const svt = getSvcTarget(p.service_category, b.crPct);
  // Use the service category target when available; fall back to the generic 100% threshold
  const crOnTarget = svt ? svt.onTarget : b.crPct >= 1.0;
  let status = "Monitor";
  if (b.fillRate >= 0.7 && crOnTarget)         status = "Healthy";
  else if (b.fillRate < 0.6 || b.crPct < 0.5) status = "Needs Redesign";
  return {
    fillRate: b.fillRate, costRecovery: b.crPct,
    profitLoss: b.profit, totalCost: b.total, revenue: b.revenue, status,
    antFillRate: a.fillRate, antCR: a.crPct, antProfit: a.profit,
    antTotal: a.total, antRevenue: a.revenue,
    varEnr:    b.enrollment - a.enrollment,
    varRev:    b.revenue    - a.revenue,
    varCost:   b.total      - a.total,
    varFill:   b.fillRate   - a.fillRate,
    varCR:     b.crPct      - a.crPct,
    varProfit: b.profit     - a.profit,
    hasActuals: b.enrollment > 0 || b.revenue > 0,
  };
}

function newProgram(staffName) {
  const last = getLastUsed(staffName);
  return {
    name:"", area:last.area||"Youth Sports", season:last.season||"Summer", year:last.year||(()=>{const d=new Date();const y=d.getMonth()>=DISTRICT_CONFIG.fyStartMonth?d.getFullYear():d.getFullYear()-1;return `${String(y).slice(-2)}-${String(y+1).slice(-2)}`;})(),
    classification:last.classification||"Community Driven", service_category:last.service_category||"",
    trend:"New", nps:0, notes:"", staff_name: staffName||"", waitlist:0,
    ant_capacity:0, ant_enrollment:0, ant_revenue:0,
    ant_personnel:0, ant_commodities:0, ant_contractuals:0,
    ant_other1:0, ant_other2:0, ant_facility_hours:0,
    ant_program_type:last.program_type||"", ant_custom_workload:0, ant_custom_type_label:"",
    act_capacity:0, act_enrollment:0, act_revenue:0,
    act_personnel:0, act_commodities:0, act_contractuals:0,
    act_other1:0, act_other2:0, act_facility_hours:0,
    act_program_type:"", act_custom_workload:0, act_custom_type_label:"",
    other1_label:"Other Direct Costs", other2_label:"Other Direct Costs 2",
    decision_log: [],
    is_archived: false,
    fee: 0, fee_per_session: null, fee_ood: null,
    nps_promoters:0,nps_passives:0,nps_detractors:0,nps_total:0,
    pricing_decision:"",pricing_target_fee:0,pricing_rationale:"",pricing_notes:"",pricing_subsidy:null,pricing_subsidy_amount:0,
    is_umbrella:false,budget_mode:"seasonal",sub_programs:[],clubhouse_alloc:null,clubhouse_alloc_act:null,
    ant_clubhouse_fee:0,act_clubhouse_fee:0,
    co_staff_name:"",co_staff_workload_pct:0,
  };
}

// ─── Formatters ───────────────────────────────────────────────────────────────
const pct     = v => `${((v||0)*100).toFixed(1)}%`;
const dollar  = v => (v||0)<0 ? `($${Math.abs(Math.round(v||0)).toLocaleString()})` : `$${Math.round(v||0).toLocaleString()}`;
const vDollar = v => v>0 ? `+$${Math.round(v).toLocaleString()}` : v<0 ? `($${Math.abs(Math.round(v)).toLocaleString()})` : "$0";
const vNum    = v => v>0 ? `+${v}` : `${v}`;
const vPct    = v => v>0 ? `+${(v*100).toFixed(1)}%` : `${(v*100).toFixed(1)}%`;
const vc      = (v, inv) => !v||v===0 ? "text-slate-700" : (inv?v<0:v>0) ? "text-green-600 font-semibold" : "text-red-500 font-semibold";

function sColor(s) {
  if (s==="Healthy") return {bg:"#EEF5E0",text:"#4A6B00",dot:"#84BD00"};
  if (s==="Monitor") return {bg:"#FEF4DC",text:"#8A5E00",dot:"#F6AB00"};
  return                    {bg:"#FDF0E6",text:"#A33900",dot:"#E35205"};
}


// ─── Season Report (print-to-PDF) ─────────────────────────────────────────────
function printSeasonReport(programs, filters) {
  const kpis        = programs.map(p=>({...p,...calcKPIs(p)}));
  const avgFill     = kpis.length ? kpis.reduce((a,p)=>a+p.fillRate,0)/kpis.length : 0;
  const avgCR       = kpis.length ? kpis.reduce((a,p)=>a+p.costRecovery,0)/kpis.length : 0;
  const totalRev    = kpis.reduce((a,p)=>a+p.revenue,0);
  const totalCost   = kpis.reduce((a,p)=>a+p.totalCost,0);
  const totalPL     = kpis.reduce((a,p)=>a+p.profitLoss,0);
  const subsidy     = kpis.reduce((a,p)=>a+Math.max(0,-p.profitLoss),0);
  const antRev      = kpis.reduce((a,p)=>a+p.antRevenue,0);
  const antCost     = kpis.reduce((a,p)=>a+p.antTotal,0);
  const antPL       = kpis.reduce((a,p)=>a+p.antProfit,0);
  const healthy     = kpis.filter(p=>p.status==="Healthy").length;
  const monitor     = kpis.filter(p=>p.status==="Monitor").length;
  const redesign    = kpis.filter(p=>p.status==="Needs Redesign").length;
  const surplus     = kpis.reduce((a,p)=>a+(p.profitLoss||0),0);
  const plSignal    = surplus>=0 ? 1 : Math.max(0, 1+(surplus/(Math.max(kpis.reduce((a,p)=>a+(p.totalCost||0),0),1)*0.5)));
  const healthScore = kpis.length ? Math.round((Math.min(avgCR,2)/2*0.40 + avgFill*0.35 + plSignal*0.15 + (healthy/kpis.length)*0.10)*100) : 0;
  const healthColor = healthScore>=75?"#84BD00":healthScore>=50?"#D4850A":"#E35205";
  const needsWork   = [...kpis].filter(p=>p.status==="Needs Redesign"||p.fillRate<0.5).sort((a,b)=>a.fillRate-b.fillRate).slice(0,5);
  const topPerf     = [...kpis].filter(p=>p.hasActuals).sort((a,b)=>b.fillRate-a.fillRate).slice(0,5);
  const today       = new Date().toLocaleDateString("en-US",{year:"numeric",month:"long",day:"numeric"});

  const th = `padding:6px 10px;font-weight:600;font-size:11px;background:#00A9CE;color:white;text-align:left;`;
  const td = `padding:6px 10px;font-size:11px;border-bottom:1px solid #f1f5f9;`;
  const tdR = td+`text-align:right;font-family:monospace;`;
  const secH = `font-weight:700;font-size:13px;color:#00A9CE;border-bottom:2px solid #00A9CE;padding-bottom:4px;margin-bottom:10px;margin-top:20px;`;

  const kpiCards = [
    {label:"Programs",      value:kpis.length,     color:"#5C462B"},
    {label:"Avg Fill Rate", value:pct(avgFill),    color:avgFill>=0.7?"#84BD00":"#E35205"},
    {label:"Avg Recovery",  value:pct(avgCR),      color:avgCR>=1?"#84BD00":"#E35205"},
    {label:"Total Net P/L", value:dollar(totalPL), color:totalPL>=0?"#84BD00":"#E35205"},
    {label:"Subsidy",       value:dollar(subsidy), color:"#E35205"},
  ].map(c=>`<div style="border:1px solid #e2e8f0;border-top:3px solid ${c.color};border-radius:6px;padding:10px 12px;">
    <div style="font-size:10px;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;">${c.label}</div>
    <div style="font-size:16px;font-weight:800;color:${c.color};margin-top:2px;">${c.value}</div>
  </div>`).join("");

  const statusCards = [
    {label:"Healthy",       value:healthy,  p:kpis.length?Math.round(healthy/kpis.length*100):0,  color:"#84BD00",bg:"#EEF5E0"},
    {label:"Monitor",       value:monitor,  p:kpis.length?Math.round(monitor/kpis.length*100):0,  color:"#D4850A",bg:"#fef9c3"},
    {label:"Needs Redesign",value:redesign, p:kpis.length?Math.round(redesign/kpis.length*100):0, color:"#E35205",bg:"#FDF0E6"},
  ].map(c=>`<div style="background:${c.bg};border-radius:6px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;">
    <div style="font-size:12px;font-weight:600;color:${c.color};">${c.label}</div>
    <div style="font-size:18px;font-weight:800;color:${c.color};">${c.value} <span style="font-size:11px;font-weight:500;">(${c.p}%)</span></div>
  </div>`).join("");

  const finRows = [
    {label:"Total Revenue", bud:antRev,  act:totalRev},
    {label:"Total Cost",    bud:antCost, act:totalCost, inv:true},
    {label:"Net P/(L)",     bud:antPL,   act:totalPL},
  ].map((r,i)=>{
    const v=r.act-r.bud; const good=r.inv?v<=0:v>=0;
    return `<tr style="background:${i%2===0?"white":"#f8fafc"}">
      <td style="${td}font-weight:600;">${r.label}</td>
      <td style="${tdR}">${dollar(r.bud)}</td>
      <td style="${tdR}">${dollar(r.act)}</td>
      <td style="${tdR}color:${good?"#84BD00":"#E35205"};font-weight:700;">${v>=0?"+":""}${dollar(v)}</td>
    </tr>`;
  }).join("");

  const topRows = topPerf.map((p,i)=>`<tr style="background:${i%2===0?"white":"#f8fafc"}">
    <td style="${td}font-weight:600;">${p.name}</td>
    <td style="${td}">${p.staff_name}</td>
    <td style="${td}">${p.area}</td>
    <td style="${tdR}color:${p.fillRate>=0.7?"#84BD00":"#E35205"};font-weight:700;">${pct(p.fillRate)}</td>
    <td style="${tdR}color:${p.costRecovery>=1?"#84BD00":"#E35205"};font-weight:700;">${pct(p.costRecovery)}</td>
    <td style="${tdR}color:${p.profitLoss>=0?"#84BD00":"#E35205"};font-weight:700;">${dollar(p.profitLoss)}</td>
    <td style="${td}">${p.status}</td>
  </tr>`).join("");

  const attnRows = needsWork.map((p,i)=>`<tr style="background:${i%2===0?"white":"#FDF0E6"}">
    <td style="${td}font-weight:600;">${p.name}</td>
    <td style="${td}">${p.staff_name}</td>
    <td style="${td}">${p.area}</td>
    <td style="${tdR}color:#E35205;font-weight:700;">${pct(p.fillRate)}</td>
    <td style="${tdR}color:${p.costRecovery<0.5?"#E35205":"#D4850A"};font-weight:700;">${pct(p.costRecovery)}</td>
    <td style="${td}color:${p.trend==="Declining"?"#E35205":"inherit"};">${p.trend}</td>
    <td style="${td}">${p.status}</td>
  </tr>`).join("");

  const allRows = [...kpis].sort((a,b)=>a.name.localeCompare(b.name)).map((p,i)=>`<tr style="background:${i%2===0?"white":"#f8fafc"}">
    <td style="${td}font-weight:600;">${p.name}</td>
    <td style="${td}">${p.staff_name}</td>
    <td style="${td}">${p.area}</td>
    <td style="${td}">${p.season} ${p.year}</td>
    <td style="${tdR}color:${p.fillRate>=0.7?"#84BD00":p.fillRate>=0.6?"#D4850A":"#E35205"};font-weight:600;">${pct(p.fillRate)}</td>
    <td style="${tdR}color:${p.costRecovery>=1?"#84BD00":p.costRecovery>=0.5?"#D4850A":"#E35205"};font-weight:600;">${pct(p.costRecovery)}</td>
    <td style="${tdR}color:${p.profitLoss>=0?"#84BD00":"#E35205"};font-weight:600;">${dollar(p.profitLoss)}</td>
    <td style="${td}">${p.status}</td>
  </tr>`).join("");

  // Build the body HTML separately (no wrapping html/head/body tags)
  const bodyHTML = `
  <div style="font-family:'Segoe UI',sans-serif;color:#1e293b;background:white;width:750px;">
    <div style="background:#00A9CE;color:white;padding:20px 28px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:flex-start;">
      <div>
        <div style="font-weight:700;font-size:20px;">{DISTRICT_CONFIG.shortName} Recreation — Season Performance Report</div>
        <div style="font-size:12px;opacity:0.75;margin-top:4px;">${filters} · Generated ${today}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:28px;font-weight:900;color:${healthColor};">${healthScore}<span style="font-size:14px;font-weight:400;color:rgba(255,255,255,0.6);">/100</span></div>
        <div style="font-size:11px;opacity:0.7;">Health Score</div>
      </div>
    </div>
    <div style="padding:0 16px 28px;">
      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:16px;">${kpiCards}</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:16px;">${statusCards}</div>
      <div style="${secH}">Financial Summary</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:16px;"><thead><tr>
        <th style="${th}">Metric</th><th style="${th}">Budget</th><th style="${th}">Actual</th><th style="${th}">Variance</th>
      </tr></thead><tbody>${finRows}</tbody></table>
      ${topPerf.length>0?`<div style="${secH}">Top Performers by Fill Rate</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:16px;"><thead><tr>
        <th style="${th}">Program</th><th style="${th}">Staff</th><th style="${th}">Area</th><th style="${th}">Fill Rate</th><th style="${th}">Cost Recovery</th><th style="${th}">Net P/(L)</th><th style="${th}">Status</th>
      </tr></thead><tbody>${topRows}</tbody></table>`:""}
      ${needsWork.length>0?`<div style="${secH}">Programs Needing Attention</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:16px;"><thead><tr>
        <th style="${th}">Program</th><th style="${th}">Staff</th><th style="${th}">Area</th><th style="${th}">Fill Rate</th><th style="${th}">Cost Recovery</th><th style="${th}">Trend</th><th style="${th}">Status</th>
      </tr></thead><tbody>${attnRows}</tbody></table>`:""}
      <div style="${secH}">All Programs</div>
      <table style="width:100%;border-collapse:collapse;"><thead><tr>
        <th style="${th}">Program</th><th style="${th}">Staff</th><th style="${th}">Area</th><th style="${th}">Season</th><th style="${th}">Fill</th><th style="${th}">Recovery</th><th style="${th}">Net P/(L)</th><th style="${th}">Status</th>
      </tr></thead><tbody>${allRows}</tbody></table>
      <div style="margin-top:24px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:10px;color:#94a3b8;display:flex;justify-content:space-between;">
        <span>Barrington Park District · Recreation Management System</span>
        <span>Confidential — Internal Use Only · Generated ${today}</span>
      </div>
    </div>
  </div>`;

  // Build full HTML document as a Blob and open via object URL — avoids popup blockers
  const fullHTML = `<!DOCTYPE html><html><head><meta charset="utf-8">
  <title>{DISTRICT_CONFIG.shortName} Season Report</title>
  <style>
    * { font-family: 'Segoe UI', sans-serif; margin: 0; padding: 0; box-sizing: border-box; }
    body { background: white; color: #1e293b; }
    table { border-collapse: collapse; width: 100%; }
    @page { margin: 0.6in; size: letter; }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
  </head><body>${bodyHTML}
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 500);
      window.onafterprint = function() { window.close(); };
    };
  <\/script>
  </body></html>`;

  const blob = new Blob([fullHTML], {type: "text/html"});
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.target   = "_blank";
  a.rel      = "noopener";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ─── CSV Export ───────────────────────────────────────────────────────────────
function exportCSV(programs) {
  const rows = programs.map(p => {
    const k = calcKPIs(p);
    return [
      p.name, p.staff_name, p.area, p.season, p.year, p.classification,
      p.service_category, p.trend, p.nps, p.waitlist,
      p.ant_enrollment, p.ant_capacity, (k.antFillRate*100).toFixed(1)+"%",
      dollar(p.ant_revenue), dollar(k.antTotal), (k.antCR*100).toFixed(1)+"%", dollar(k.antProfit),
      p.act_enrollment, p.act_capacity, (k.fillRate*100).toFixed(1)+"%",
      dollar(p.act_revenue), dollar(k.totalCost), (k.costRecovery*100).toFixed(1)+"%", dollar(k.profitLoss),
      k.status, p.notes||""
    ].map(v => `"${String(v||"").replace(/"/g,'""')}"`).join(",");
  });
  const headers = [
    "Program","Staff","Area","Season","Year","Classification","Service Category","Trend","NPS","Waitlist",
    "Bud. Enrollment","Bud. Capacity","Bud. Fill Rate","Bud. Revenue","Bud. Total Cost","Bud. Cost Recovery","Bud. Net P/L",
    "Act. Enrollment","Act. Capacity","Act. Fill Rate","Act. Revenue","Act. Total Cost","Act. Cost Recovery","Act. Net P/L",
    "Status","Notes"
  ].join(",");
  const blob = new Blob([headers+"\n"+rows.join("\n")], {type:"text/csv"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${DISTRICT_CONFIG.reportPrefix}_Programs_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
}

// ─── Program Completion Status ────────────────────────────────────────────────
function completionTag(p) {
  const hasBudget = (p.ant_enrollment||0)>0 || (p.ant_revenue||0)>0;
  const hasActs   = (p.act_enrollment||0)>0 || (p.act_revenue||0)>0;
  if(hasActs)   return {label:"Complete",     bg:"#EEF5E0",text:"#4A6B00"};
  if(hasBudget) return {label:"Needs Actuals",bg:"#FEF4DC",text:"#8A5E00"};
  return            {label:"Budgeted Only",   bg:"#f1f5f9",text:"#64748b"};
}

// ─── UI Primitives ────────────────────────────────────────────────────────────
// ─── Cost Recovery Gap Panel ──────────────────────────────────────────────────
// ─── NPS CSV Uploader ──────────────────────────────────────────────────────────
// Reads a CSV where one column contains 1-10 ratings, calculates NPS
// Promoters = 9-10, Passives = 7-8, Detractors = 0-6
// NPS = ((Promoters - Detractors) / Total) * 100, rounded to nearest whole number
function NPSUploader({programId,programName,currentNPS,currentTotal,onSave,onClear}){
  const [dragging,setDragging]=useState(false);
  const [result,setResult]=useState(null);
  const [error,setError]=useState("");
  const [preview,setPreview]=useState(null);
  const [ratingCol,setRatingCol]=useState("");
  const [headers,setHeaders]=useState([]);
  const [rows,setRows]=useState([]);
  const [saving,setSaving]=useState(false);
  const [confirmClear,setConfirmClear]=useState(false);

  function processData(hdrs,data){
    setHeaders(hdrs);
    setRows(data);
    setError("");
    // Auto-detect rating column: mostly 0-10 integers
    let bestCol="";let bestScore=0;
    hdrs.forEach((h,i)=>{
      const vals=data.map(r=>parseFloat(r[i])).filter(v=>!isNaN(v)&&v>=0&&v<=10);
      const score=data.length>0?vals.length/data.length:0;
      if(score>bestScore){bestScore=score;bestCol=h;}
    });
    if(bestCol)setRatingCol(bestCol);
    setResult(null);
    setPreview({hdrs,data});
  }

  function parseCSV(text){
    const lines=text.trim().split(/\r?\n/);
    if(lines.length<2){setError("CSV needs at least a header row and one data row.");return;}
    const parseRow=(line)=>{
      const cells=[];let cur="";let inQ=false;
      for(let i=0;i<line.length;i++){
        const ch=line[i];
        if(ch==='"'){inQ=!inQ;}
        else if(ch===","&&!inQ){cells.push(cur.trim());cur="";}
        else{cur+=ch;}
      }
      cells.push(cur.trim());
      return cells;
    };
    const hdrs=parseRow(lines[0]);
    const data=lines.slice(1).filter(l=>l.trim()).map(parseRow);
    processData(hdrs,data);
  }

  function parseExcel(buffer){
    try{
      const XLSX=window.XLSX;
      if(!XLSX){setError("Excel support loading — try again in a moment.");return;}
      const wb=XLSX.read(buffer,{type:"array"});
      const ws=wb.Sheets[wb.SheetNames[0]];
      const json=XLSX.utils.sheet_to_json(ws,{header:1,defval:""});
      if(json.length<2){setError("Spreadsheet needs at least a header row and one data row.");return;}
      const hdrs=json[0].map(h=>String(h||""));
      const data=json.slice(1).filter(r=>r.some(c=>c!=="")).map(r=>r.map(c=>String(c||"")));
      processData(hdrs,data);
    }catch(e){
      setError("Could not read Excel file. Try saving as CSV and uploading that.");
    }
  }

  function handleFile(file){
    if(!file)return;
    const isCSV=file.name.match(/\.csv$/i);
    const isExcel=file.name.match(/\.(xlsx|xls)$/i);
    if(!isCSV&&!isExcel){setError("Please upload a .csv, .xlsx, or .xls file.");return;}
    setError("");
    const reader=new FileReader();
    if(isCSV){
      reader.onload=e=>parseCSV(e.target.result);
      reader.readAsText(file);
    } else {
      reader.onload=e=>parseExcel(new Uint8Array(e.target.result));
      reader.readAsArrayBuffer(file);
    }
  }

  function calculate(){
    if(!ratingCol){setError("Select the column containing ratings.");return;}
    const colIdx=headers.indexOf(ratingCol);
    if(colIdx<0){setError("Column not found.");return;}
    let promoters=0,passives=0,detractors=0,invalid=0;
    rows.forEach(row=>{
      const val=parseFloat(row[colIdx]);
      if(isNaN(val)||val<0||val>10){invalid++;return;}
      const rounded=Math.round(val);
      if(rounded>=9)promoters++;
      else if(rounded>=7)passives++;
      else detractors++;
    });
    const total=promoters+passives+detractors;
    if(total===0){setError("No valid 0–10 ratings found in that column.");return;}
    const nps=Math.round(((promoters-detractors)/total)*100);
    setResult({promoters,passives,detractors,total,nps,invalid});
    setError("");
  }

  async function saveNPS(){
    if(!result)return;
    setSaving(true);
    onSave(result.nps,result.promoters,result.passives,result.detractors,result.total);
    setSaving(false);
    setPreview(null);setRows([]);setHeaders([]);setResult(null);setRatingCol("");
  }

  const npsColor=result?(result.nps>=50?"#84BD00":result.nps>=0?"#F6AB00":"#E35205"):"#64748b";

  // Load SheetJS if not already loaded
  if(typeof window!=="undefined"&&!window.XLSX){
    const s=document.createElement("script");
    s.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
    document.head.appendChild(s);
  }

  return(
    <div className="space-y-4">
      {/* Current NPS display with delete */}
      {currentNPS>0&&(
        <div className="flex items-center gap-3 p-3 rounded-lg border border-slate-100 bg-slate-50">
          <div className="flex-1">
            <div className="text-xs text-slate-700 uppercase tracking-wide font-semibold">Current NPS Score</div>
            <div className="text-2xl font-black" style={{color:currentNPS>=50?"#84BD00":currentNPS>=0?"#F6AB00":"#E35205"}}>{currentNPS}</div>
            {currentTotal>0&&<div className="text-xs text-slate-700">Based on {currentTotal} responses</div>}
          </div>
          <div className="text-xs text-slate-700 leading-relaxed flex-1">
            NPS ranges from −100 to +100.<br/>≥50 = Excellent · ≥0 = Good · &lt;0 = Needs work
          </div>
          <div className="shrink-0">
            {!confirmClear?(
              <button onClick={()=>setConfirmClear(true)}
                className="text-xs text-red-400 hover:text-red-600 border border-red-200 hover:border-red-400 px-2.5 py-1 rounded-lg transition">
                Clear NPS
              </button>
            ):(
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-700">Sure?</span>
                <button onClick={()=>{onClear();setConfirmClear(false);}}
                  className="text-xs font-bold text-white px-2.5 py-1 rounded-lg" style={{background:"#E35205"}}>Yes, clear</button>
                <button onClick={()=>setConfirmClear(false)}
                  className="text-xs text-slate-700 hover:text-slate-800">Cancel</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Upload zone */}
      <div
        onDragOver={e=>{e.preventDefault();setDragging(true);}}
        onDragLeave={()=>setDragging(false)}
        onDrop={e=>{e.preventDefault();setDragging(false);handleFile(e.dataTransfer.files[0]);}}
        className="rounded border-2 border-dashed p-6 text-center transition cursor-pointer"
        style={{borderColor:dragging?"#29ABE2":"#cbd5e1",background:dragging?"#f0f9ff":"#f8fafc"}}
        onClick={()=>document.getElementById("nps-csv-"+programId)?.click()}>
        <input id={"nps-csv-"+programId} type="file" accept=".csv,.xlsx,.xls" className="hidden"
          onChange={e=>handleFile(e.target.files[0])}/>
        <div className="text-2xl mb-2">📊</div>
        <div className="text-sm font-semibold text-slate-800">Drop your survey file here or click to browse</div>
        <div className="text-xs text-slate-700 mt-1">Supports <strong>.csv</strong>, <strong>.xlsx</strong>, and <strong>.xls</strong> — the app finds the rating column automatically</div>
      </div>

      {error&&<div className="text-sm text-red-600 font-medium">{error}</div>}

      {/* Column selector + calculate */}
      {preview&&(
        <div className="space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex-1 min-w-48">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Which column has the 1–10 ratings?</label>
              <select value={ratingCol} onChange={e=>setRatingCol(e.target.value)}
                className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="">Select column…</option>
                {headers.map(h=><option key={h}>{h}</option>)}
              </select>
            </div>
            <button onClick={calculate}
              className="shrink-0 px-4 py-2 text-sm font-bold rounded-lg text-white mt-4"
              style={{background:"#00A9CE"}}>
              Calculate NPS
            </button>
          </div>
          <div className="text-xs text-slate-700">{preview.data.length} response{preview.data.length!==1?"s":""} loaded · {headers.length} columns detected</div>
        </div>
      )}

      {/* Result */}
      {result&&(
        <div className="rounded border overflow-hidden" style={{borderColor:"#e2e8f0"}}>
          <div className="px-4 py-3 flex items-center justify-between" style={{background:"#f8fafc"}}>
            <div>
              <div className="text-xs text-slate-700 uppercase tracking-wide font-semibold mb-0.5">Calculated NPS</div>
              <div className="text-3xl font-black" style={{color:npsColor}}>{result.nps}</div>
            </div>
            <div className="text-right text-xs text-slate-700 space-y-0.5">
              <div><span className="font-bold text-green-600">{result.promoters}</span> Promoters (9–10)</div>
              <div><span className="font-bold text-amber-500">{result.passives}</span> Passives (7–8)</div>
              <div><span className="font-bold text-red-500">{result.detractors}</span> Detractors (0–6)</div>
              <div className="text-slate-700">{result.total} total{result.invalid>0?` · ${result.invalid} skipped`:""}</div>
            </div>
          </div>
          <div className="px-4 py-2 text-xs text-slate-700 border-t border-slate-100">
            Formula: ((Promoters − Detractors) ÷ Total) × 100
          </div>
          <div className="px-4 py-3 border-t border-slate-100 flex justify-end">
            <button onClick={saveNPS} disabled={saving}
              className="px-5 py-2 text-sm font-bold rounded-lg text-white disabled:opacity-40"
              style={{background:"#00A9CE"}}>
              {saving?"Saving…":"Save NPS to Program →"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}


function Badge({status}) {
  const c = sColor(status);
  return (
    <span style={{background:c.bg,color:c.text,border:`1px solid ${c.dot}40`,borderRadius:"20px",letterSpacing:"0.05em"}} className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
      <span style={{background:c.dot,borderRadius:"50%",width:"5px",height:"5px",display:"inline-block",flexShrink:0}}/>{status}
    </span>
  );
}

function KCard({label,value,sub,accent,onClick,target}) {
  return (
    <div onClick={onClick} style={{borderTop:`3px solid ${accent||"#00A9CE"}`}}
      className={`bg-white rounded-lg p-4 shadow-sm ${onClick?"cursor-pointer hover:shadow-md transition":""}`}>
      <div className="flex items-start justify-between gap-1 mb-1">
        <div className="text-xs font-semibold text-slate-700 uppercase tracking-wider">{label}</div>
        {target && <div className="text-xs text-slate-400 font-medium shrink-0">↗ {target}</div>}
      </div>
      <div className="text-2xl font-bold" style={{color:"#5C462B"}}>{value}</div>
      {sub && <div className="text-xs text-slate-700 mt-0.5">{sub}</div>}
    </div>
  );
}

function PBar({label,actual,budget,ff,inv}) {
  const p    = budget>0 ? Math.min((actual/budget)*100,150) : 0;
  const v    = actual - budget;
  const good = inv ? v<=0 : v>=0;
  const bc   = p>=100 ? (inv?"#E35205":"#84BD00") : p>=75 ? "#F6AB00" : "#E35205";
  return (
    <div className="space-y-1">
      <div className="flex justify-between items-center">
        <span className="text-xs font-semibold text-slate-700 uppercase tracking-wide">{label}</span>
        <span className={`text-xs font-bold ${good?"text-green-600":"text-red-500"}`}>{v>=0?"+":""}{ff?ff(v):v}</span>
      </div>
      <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
        <div className="h-full rounded-full" style={{width:`${Math.min(p,100)}%`,backgroundColor:bc}}/>
      </div>
      <div className="flex justify-between text-xs text-slate-700">
        <span>Budget: <span className="font-semibold text-slate-700">{ff?ff(budget):budget}</span></span>
        <span>Actual: <span className="font-semibold text-slate-700">{ff?ff(actual):actual}</span></span>
      </div>
    </div>
  );
}

function Inp({label,type="text",value,onChange,options,min,max,hint,placeholder,required,maxLen,autoComplete="off"}) {
  const cls = "w-full px-3 py-2 text-sm focus:outline-none transition bg-white";
  const style = {border:"1px solid rgba(92,70,43,0.15)",borderRadius:"2px"};
  // For number inputs: track a local display string so backspace/delete work freely
  const [localVal, setLocalVal] = useState(null);
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-bold uppercase" style={{letterSpacing:"0.10em",color:"#6B5744"}}>
        {label}{required&&<span style={{color:"#E35205"}} className="ml-0.5">*</span>}
      </label>
      {options
        ? <select className={cls} style={style} value={value||""} onChange={e=>onChange(e.target.value)}>
            {options.map(o=><option key={o} value={o}>{o}</option>)}
          </select>
        : type==="number"
          ? <input className={cls} type="number"
              value={localVal!==null ? localVal : (value===0||value==="0" ? "0" : value||"")}
              min={min} max={max}
              placeholder={placeholder||""}
              inputMode="decimal"
              style={{...style, MozAppearance:"textfield"}}
              onChange={e=>{
                const raw=e.target.value;
                setLocalVal(raw);
                if(raw==="") onChange(0);
                else { const n=parseFloat(raw); if(!isNaN(n)) onChange(n); }
              }}
              onBlur={()=>setLocalVal(null)}/>
          : <input className={cls} style={style} type={type}
              value={value||""}
              placeholder={placeholder||""}
              maxLength={maxLen||500}
              onChange={e=>onChange(e.target.value)}/>
      }
      {hint&&<span className="text-xs" style={{color:"#6B5744",fontWeight:"300"}}>{hint}</span>}
    </div>
  );
}

// ─── Confirm Delete Modal ─────────────────────────────────────────────────────
function ConfirmModal({message,onConfirm,onCancel,confirmLabel="Delete",confirmColor="#E35205"}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{background:"rgba(15,23,42,0.5)"}} role="dialog" aria-modal="true">
      <div className="bg-white rounded shadow-2xl w-full max-w-sm p-6 space-y-4">
        <div className="text-base font-bold font-semibold">Are you sure?</div>
        <div className="text-sm text-slate-700">{message}</div>
        <div className="flex justify-end gap-3 pt-2">
          <button onClick={onCancel} className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg hover:bg-gray-200">Cancel</button>
          <button onClick={onConfirm} className="px-4 py-2 text-sm font-semibold text-white rounded-lg" style={{backgroundColor:confirmColor}}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

// ─── Cost Breakdown Panel ─────────────────────────────────────────────────────
function CostPanel({px,p,set,isManager=false}) {
  const isAnt = px==="ant_";
  const c   = calcCR(p, px);
  const lc  = isAnt ? "text-blue-500"  : "text-slate-700";
  const vc2 = isAnt ? "text-blue-700"  : "text-slate-800";
  const rBg = isAnt ? "#E6F6FB" : "#f8fafc";
  const rBd = isAnt ? "#B5E0EE" : "#e2e8f0";
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Inp label="Capacity"    type="number" value={p[px+"capacity"]}   onChange={set(px+"capacity")}   min={0}/>
        <Inp label="Enrollment"  type="number" value={p[px+"enrollment"]} onChange={set(px+"enrollment")} min={0}/>
        <Inp label="Revenue ($)" type="number" value={p[px+"revenue"]}    onChange={set(px+"revenue")}    min={0}/>
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <input
              className="text-xs font-semibold text-slate-700 uppercase tracking-wide bg-transparent border-b border-dashed border-gray-200 focus:border-blue-400 focus:outline-none w-full"
              value={p.revenue2_label!==undefined?p.revenue2_label:"Additional Revenue"}
              onChange={e=>set("revenue2_label")(e.target.value)}
              placeholder="Additional Revenue"
              title="Click to rename this revenue line"
            />
            <span className="text-xs text-slate-700 shrink-0">($)</span>
          </div>
          <input type="number" min={0} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-300" value={p[px+"revenue2"]||""} onChange={e=>set(px+"revenue2")(parseFloat(e.target.value)||0)} placeholder="0"/>
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <input
              className="text-xs font-semibold text-slate-700 uppercase tracking-wide bg-transparent border-b border-dashed border-gray-200 focus:border-blue-400 focus:outline-none w-full"
              value={p.revenue3_label!==undefined?p.revenue3_label:"Additional Revenue 2"}
              onChange={e=>set("revenue3_label")(e.target.value)}
              placeholder="Additional Revenue 2"
              title="Click to rename this revenue line"
            />
            <span className="text-xs text-slate-700 shrink-0">($)</span>
          </div>
          <input type="number" min={0} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-300" value={p[px+"revenue3"]||""} onChange={e=>set(px+"revenue3")(parseFloat(e.target.value)||0)} placeholder="0"/>
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Per Class / Session Fee</span>
            <span className="text-xs text-slate-500 shrink-0">($)</span>
          </div>
          <input type="number" min={0} className="w-full rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-200 text-slate-600" value={p.fee_per_session||""} onChange={e=>set("fee_per_session")(parseFloat(e.target.value)||null)} placeholder="Reference only"/>
          <div className="text-xs text-slate-400 leading-tight">Reference only — does not affect calculations</div>
        </div>
      </div>
      <div>
        <div className="text-xs font-bold text-slate-700 uppercase tracking-widest mb-3">Direct Costs</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Inp label="Personnel ($)"            type="number" value={p[px+"personnel"]}      onChange={set(px+"personnel")}      min={0}/>
          <Inp label="Commodities ($)"          type="number" value={p[px+"commodities"]}    onChange={set(px+"commodities")}    min={0}/>
          <Inp label="Contractuals ($)"         type="number" value={p[px+"contractuals"]}   onChange={set(px+"contractuals")}   min={0}/>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1">
              <input
                className="text-xs font-semibold text-slate-700 uppercase tracking-wide bg-transparent border-b border-dashed border-gray-200 focus:border-blue-400 focus:outline-none w-full"
                value={p.other1_label!==undefined?p.other1_label:"Other Direct Costs"}
                onChange={e=>set("other1_label")(e.target.value)}
                placeholder="Other Direct Costs"
                title="Click to rename this cost line"
              />
              <span className="text-xs text-slate-700 shrink-0">($)</span>
            </div>
            <input type="number" min={0} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-300" value={p[px+"other1"]||""} onChange={e=>set(px+"other1")(parseFloat(e.target.value)||0)} placeholder="0"/>
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1">
              <input
                className="text-xs font-semibold text-slate-700 uppercase tracking-wide bg-transparent border-b border-dashed border-gray-200 focus:border-blue-400 focus:outline-none w-full"
                value={p.other2_label!==undefined?p.other2_label:"Other Direct Costs 2"}
                onChange={e=>set("other2_label")(e.target.value)}
                placeholder="Other Direct Costs 2"
                title="Click to rename this cost line"
              />
              <span className="text-xs text-slate-700 shrink-0">($)</span>
            </div>
            <input type="number" min={0} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-300" value={p[px+"other2"]||""} onChange={e=>set(px+"other2")(parseFloat(e.target.value)||0)} placeholder="0"/>
          </div>
          <Inp label="Facility Hours"           type="number" value={p[px+"facility_hours"]} onChange={set(px+"facility_hours")} min={0} hint={"$"+FACILITY_COST_PER_HR+"/hr allocated"}/>
          {p.area==="Clubhouse"&&(
            <div className="sm:col-span-2">
              <Inp label="Clubhouse Allocation Fees ($)" type="number"
                value={p[px+"clubhouse_fee"]||""}
                onChange={set(px+"clubhouse_fee")}
                min={0}
                hint="Set automatically by the Clubhouse Allocation Tool in Guide & Resources. Site-specific allocated costs — kept separate from general personnel, commodities, and contractuals above."/>
            </div>
          )}
        </div>
      </div>
      <div>
        <div className="text-xs font-bold text-slate-700 uppercase tracking-widest mb-3">Staff Workload</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Inp label="Program Type" value={p[px+"program_type"]||"Custom"} onChange={v=>{
              set(px+"program_type")(v);
              const typePct = PROGRAM_TYPES.find(t=>t.label===v)?.pct||0;
              if(v!=="Custom") {
                set(px+"custom_workload")(parseFloat((typePct*100).toFixed(1)));
                set(px+"custom_workload_display")(undefined);
              } else {
                set(px+"custom_workload")(0);
                set(px+"custom_workload_display")(undefined);
              }
            }} options={["Custom",...PROGRAM_TYPES.map(t=>t.label)]}/>
            {p[px+"program_type"]&&p[px+"program_type"]!=="Custom"&&(()=>{
              const hint=PROGRAM_TYPES.find(t=>t.label===p[px+"program_type"])?.hint;
              return hint?<div className="text-xs text-slate-700 mt-1 leading-snug">{hint}</div>:null;
            })()}
          </div>
          {(!p[px+"program_type"]||p[px+"program_type"]==="Custom")
            ? <div className="space-y-2">
                <Inp label="Custom Type Name (optional)" type="text"
                  value={p[px+"custom_type_label"]||""}
                  onChange={set(px+"custom_type_label")}
                  placeholder="e.g. Multi-Site Supervisor, Hybrid Program…"
                  hint="Describe this program type for your own reference."/>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Custom Workload %</label>
                  <input
                    type="number" min={0} max={100}
                    className="w-full rounded border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:border-blue-400 bg-white transition"
                    style={{MozAppearance:"textfield"}}
                    value={p[px+"custom_workload_display"]!==undefined ? p[px+"custom_workload_display"] : (p[px+"custom_workload"]||"")}
                    placeholder="e.g. 5"
                    onChange={e=>{
                      const raw=e.target.value;
                      set(px+"custom_workload_display")(raw);
                      if(raw!==""){const n=parseFloat(raw);if(!isNaN(n))set(px+"custom_workload")(n);}
                      else set(px+"custom_workload")(0);
                    }}
                    onBlur={e=>{
                      set(px+"custom_workload_display")(undefined);
                    }}
                  />
                  <span className="text-xs text-slate-700">% of the $97,700 FT annual salary attributed to this program. Not your overall job — just this program's share.</span>
                </div>
              </div>
            : isManager
              ? (()=>{
                const typePct=((PROGRAM_TYPES.find(t=>t.label===p[px+"program_type"])?.pct||0)*100);
                return(
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Workload % (editable)</label>
                    <input
                      type="number" min={0} max={100}
                      className="w-full rounded border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:border-blue-400 bg-white transition"
                      style={{MozAppearance:"textfield"}}
                      value={p[px+"custom_workload_display"]!==undefined ? p[px+"custom_workload_display"] : (p[px+"custom_workload"]||typePct)}
                      onChange={e=>{
                        const raw=e.target.value;
                        // Store raw string so user can type/delete freely
                        set(px+"custom_workload_display")(raw);
                        // Only commit a real number to the actual field
                        if(raw===""){ set(px+"custom_workload")(typePct); }
                        else{ const n=parseFloat(raw); if(!isNaN(n)) set(px+"custom_workload")(n); }
                      }}
                      onBlur={e=>{
                        // On blur clear the display override so it shows the clean value
                        set(px+"custom_workload_display")(undefined);
                        if(e.target.value===""){ set(px+"custom_workload")(typePct); }
                      }}
                    />
                    <span className="text-xs text-slate-700">{`% of the $97,700 FT salary for this program only. Clear to reset to default (${typePct.toFixed(1)}%)`}</span>
                  </div>
                );
              })()
              : <div className="flex flex-col gap-1 justify-center">
                  <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Estimated Workload %</label>
                  <div className="text-lg font-bold text-slate-800">{((PROGRAM_TYPES.find(t=>t.label===p[px+"program_type"])?.pct||0)*100).toFixed(1)}%</div>
                  <div className="text-xs text-slate-700">Based on program type</div>
                </div>
          }
        </div>
      </div>
      <div className="rounded-lg p-4 space-y-3" style={{background:rBg,border:`1px solid ${rBd}`}}>
        <div className="text-xs font-bold uppercase tracking-widest" style={{color:isAnt?"#00A9CE":"#64748b"}}>Calculated Results</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-sm">
          {[["Total Costs",dollar(c.direct)],["Admin Overhead (10%)",dollar(c.ao)],["Allocated FT Staff",dollar(c.ftStaff)],
            ["Allocated Facility",dollar(c.facility)],["Total Program Cost",dollar(c.total)],["Fill Rate",pct(c.fillRate)]].map(([l,v])=>(
            <div key={l}><div className={`text-xs ${lc}`}>{l}</div><div className={`font-bold ${vc2}`}>{v}</div></div>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-3 pt-3" style={{borderTop:`1px solid ${rBd}`}}>
          <div><div className={`text-xs ${lc}`}>Cost Recovery</div><div className={`text-xl font-black ${c.crPct>=1?"text-green-600":"text-amber-500"}`}>{pct(c.crPct)}</div></div>
          <div><div className={`text-xs ${lc}`}>Subsidy</div><div className={`text-xl font-black ${vc2}`}>{pct(Math.max(0,c.subPct))}</div></div>
          <div><div className={`text-xs ${lc}`}>Net Profit/(Loss)</div><div className={`text-xl font-black ${c.profit>=0?"text-green-600":"text-red-500"}`}>{dollar(c.profit)}</div></div>
        </div>
      </div>
    </div>
  );
}

// ─── Staff Setup ───────────────────────────────────────────────────────
// ─── Error Boundary (catches render crashes) ─────────────────────────────────
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(err) { return { error: err }; }
  render() {
    if (this.state.error) {
      return (
        <div style={{padding:"40px",fontFamily:"sans-serif",maxWidth:"600px",margin:"0 auto"}}>
          <h2 style={{color:"#E35205"}}>Something went wrong</h2>
          <p style={{color:"#555",marginTop:"8px"}}>The app crashed with this error:</p>
          <pre style={{background:"#f5f5f5",padding:"16px",borderRadius:"4px",overflow:"auto",fontSize:"13px",marginTop:"12px",color:"#333"}}>
            {this.state.error.message}
            {"\n\n"}
            {this.state.error.stack}
          </pre>
          <button onClick={()=>window.location.reload()} 
            style={{marginTop:"16px",padding:"8px 16px",background:"#00A9CE",color:"white",border:"none",borderRadius:"4px",cursor:"pointer"}}>
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}


function BGPDLogo({size=48}){
  // District logo — replace this SVG with the client district's logo
  // Update DISTRICT_CONFIG.name/shortName/abbreviation above
  return(
    <svg width={size} height={size} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
      {/* Sky blue ring */}
      <circle cx="50" cy="50" r="44" fill="none" stroke="#29ABE2" strokeWidth="6"/>
      <circle cx="50" cy="50" r="38" fill="none" stroke="#29ABE2" strokeWidth="2" opacity="0.5"/>
      {/* Bison silhouette in bronze */}
      <g transform="translate(18,22) scale(0.64)">
        <path fill="#8B7335" d="M14,45 C14,45 10,38 12,30 C14,22 20,18 26,20 C28,14 34,10 40,12
          C42,8 48,6 52,10 C58,6 66,8 68,16 C74,16 80,22 78,30
          C82,32 84,38 80,44 C84,46 86,54 80,58
          C84,64 80,72 72,70 C70,76 62,78 56,72
          C52,76 44,76 40,70 C34,74 26,70 26,62
          C18,62 12,54 14,45 Z"/>
      </g>
    </svg>
  );
}

// ─── PIN hash helper ─────────────────────────────────────────────────────────
async function hashPin(name, pin) {
  const msg = new TextEncoder().encode(name.toLowerCase().trim() + ":" + pin);
  const buf = await crypto.subtle.digest("SHA-256", msg);
  return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,"0")).join("");
}

// ─── Staff Setup / PIN Login ──────────────────────────────────────────────────
function StaffSetup({onConfirm}) {
  const [step, setStep]   = useState("name");   // name | pin_entry | pin_setup | pin_confirm
  const [name, setName]   = useState("");
  const [pin,  setPin]    = useState("");
  const [pin2, setPin2]   = useState("");
  const [err,  setErr]    = useState("");
  const [busy, setBusy]   = useState(false);

  async function handleName() {
    const n = name.trim().toLowerCase();
    if(!n) return;
    setBusy(true); setErr("");
    try {
      const {data, error} = await supabase.from("staff_pins")
        .select("staff_name").eq("staff_name", n).maybeSingle();
      if(error) {
        // Table missing or network error — fall back to name-only login
        onConfirm(name.trim()); return;
      }
      setStep(data ? "pin_entry" : "pin_setup");
    } catch(e) {
      onConfirm(name.trim()); // graceful fallback
    } finally {
      setBusy(false);
    }
  }

  async function handlePinEntry() {
    if(pin.length < 4) { setErr("PIN must be at least 4 digits."); return; }
    setBusy(true); setErr("");
    const hash = await hashPin(name.trim().toLowerCase(), pin);
    const {data, error} = await supabase.from("staff_pins")
      .select("staff_name")
      .eq("staff_name", name.trim().toLowerCase())
      .eq("pin_hash", hash)
      .maybeSingle();
    setBusy(false);
    if(error || !data) { setErr("Incorrect PIN. Try again."); setPin(""); return; }
    onConfirm(name.trim());
  }

  async function handlePinSetup() {
    if(pin.length < 4) { setErr("PIN must be at least 4 digits."); return; }
    setStep("pin_confirm"); setPin2(""); setErr("");
  }

  async function handlePinConfirm() {
    if(pin !== pin2) { setErr("PINs don't match. Try again."); setPin2(""); return; }
    setBusy(true); setErr("");
    const hash = await hashPin(name.trim().toLowerCase(), pin);
    const {error} = await supabase.from("staff_pins").insert({
      staff_name: name.trim().toLowerCase(),
      pin_hash:   hash,
      updated_at: new Date().toISOString(),
    });
    setBusy(false);
    if(error) { setErr("Could not save PIN. Try again."); return; }
    onConfirm(name.trim());
  }

  function reset() { setStep("name"); setName(""); setPin(""); setPin2(""); setErr(""); }

  const titles = {
    name:        { h:"Sign In",           sub:"Enter your first and last name" },
    pin_entry:   { h:"Enter Your PIN",    sub:`Welcome back, ${name}` },
    pin_setup:   { h:"Create a PIN",      sub:"Choose a 4–8 digit PIN for your account" },
    pin_confirm: { h:"Confirm Your PIN",  sub:"Re-enter your PIN to confirm" },
  };
  const {h, sub} = titles[step];

  return (
    <div className="min-h-screen flex items-center justify-center p-6"
      style={{background:"#F8F7F4",fontFamily:"'Nunito Sans',Arial,sans-serif"}}>
      <div className="w-full max-w-sm">
        <div className="text-center pb-8">
          <div className="flex justify-center mb-5"><BGPDLogo size={56}/></div>
          <div className="font-bold tracking-widest uppercase" style={{fontSize:"11px",color:"#5C462B",letterSpacing:"0.16em"}}>{DISTRICT_CONFIG.name}</div>
          <div className="mt-1 text-xs font-bold tracking-widest uppercase" style={{color:"#00A9CE",letterSpacing:"0.14em"}}>Recreation Program Management</div>
        </div>
        <div style={{background:"#ffffff",border:"1px solid rgba(92,70,43,0.15)",borderRadius:"4px",padding:"2.5rem 2rem"}}>
          <div className="text-center mb-6">
            <div className="font-bold mb-1" style={{color:"#5C462B",fontSize:"13px",letterSpacing:"0.08em",textTransform:"uppercase"}}>{h}</div>
            <div className="text-xs" style={{color:"#6B5744",fontWeight:"300"}}>{sub}</div>
          </div>
          <div className="space-y-4">

            {step==="name"&&(
              <>
                <Inp label="First & Last Name" value={name} onChange={setName}
                  placeholder="e.g. Jane Smith" required
                  onKeyDown={e=>e.key==="Enter"&&name.trim()&&handleName()}/>
                {err&&<div className="text-xs font-semibold" style={{color:"#E35205"}}>{err}</div>}
                <button onClick={handleName} disabled={!name.trim()||busy}
                  className="w-full py-2.5 text-xs font-bold transition disabled:opacity-40"
                  style={{backgroundColor:"#00A9CE",color:"#fff",borderRadius:"2px",letterSpacing:"0.10em",textTransform:"uppercase",border:"none"}}>
                  {busy?"Checking…":"Continue →"}
                </button>
              </>
            )}

            {(step==="pin_entry"||step==="pin_setup"||step==="pin_confirm")&&(
              <>
                <div>
                  <label className="block text-xs font-semibold uppercase mb-1.5" style={{letterSpacing:"0.10em",color:"#6B5744"}}>
                    {step==="pin_confirm"?"Confirm PIN":"PIN"}
                  </label>
                  <input
                    type="password" inputMode="numeric" maxLength={8}
                    placeholder="••••"
                    value={step==="pin_confirm"?pin2:pin}
                    onChange={e=>{
                      const v=e.target.value.replace(/\D/g,"").slice(0,8);
                      step==="pin_confirm"?setPin2(v):setPin(v);
                    }}
                    onKeyDown={e=>{
                      if(e.key!=="Enter") return;
                      if(step==="pin_entry")   handlePinEntry();
                      else if(step==="pin_setup")   handlePinSetup();
                      else if(step==="pin_confirm") handlePinConfirm();
                    }}
                    className="w-full rounded px-3 py-2.5 text-sm font-mono tracking-widest text-center"
                    style={{border:"1px solid rgba(92,70,43,0.15)",borderRadius:"2px",outline:"none"}}
                    autoFocus/>
                  {step==="pin_setup"&&(
                    <p className="text-xs mt-1.5" style={{color:"#A09080"}}>4 to 8 digits. You'll need this every time you sign in.</p>
                  )}
                </div>
                {err&&<div className="text-xs font-semibold" style={{color:"#E35205"}}>{err}</div>}
                <button
                  onClick={step==="pin_entry"?handlePinEntry:step==="pin_setup"?handlePinSetup:handlePinConfirm}
                  disabled={(step==="pin_confirm"?pin2.length:pin.length)<4||busy}
                  className="w-full py-2.5 text-xs font-bold transition disabled:opacity-40"
                  style={{backgroundColor:"#00A9CE",color:"#fff",borderRadius:"2px",letterSpacing:"0.10em",textTransform:"uppercase",border:"none"}}>
                  {busy?"Verifying…":step==="pin_entry"?"Sign In →":step==="pin_setup"?"Next →":"Create Account →"}
                </button>
                <button onClick={reset} className="w-full text-xs py-1"
                  style={{color:"#A09080",background:"none",border:"none"}}>
                  ← Back
                </button>
              </>
            )}

          </div>
        </div>
        <p className="text-center text-xs mt-6" style={{color:"#6B5744"}}>{DISTRICT_CONFIG.copyright}</p>
      </div>
    </div>
  );
}


// ─── Duplicate Modal ──────────────────────────────────────────────────────────
function DupModal({program,onConfirm,onCancel}) {
  const nextSeason = {Spring:"Summer",Summer:"Fall",Fall:"Winter",Winter:"Spring","All Year":"All Year"};
  const nextYear   = program.season==="Winter" ? String(parseInt(program.year)+1) : program.year;
  const [season,setSeason] = useState(nextSeason[program.season]||"Summer");
  const [year,setYear]     = useState(nextYear);
  const [carry,setCarry]   = useState(null);
  const sel = "w-full rounded border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 bg-white";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{background:"rgba(15,23,42,0.5)"}}>
      <div className="bg-white rounded shadow-2xl w-full max-w-md">
        <div className="px-6 py-5 border-b border-slate-100">
          <div className="text-base font-bold font-semibold">Duplicate Program</div>
          <div className="text-sm text-slate-700 mt-0.5">Creating a copy of <span className="font-semibold text-slate-700">{program.name}</span></div>
        </div>
        <div className="px-6 py-5 space-y-5">
          <div>
            <div className="text-xs font-bold text-slate-700 uppercase tracking-widest mb-3">New Season</div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Season</label>
                <select className={sel} value={season} onChange={e=>setSeason(e.target.value)}>
                  {SEASONS.map(s=><option key={s}>{s}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Year</label>
                <select className={sel} value={year} onChange={e=>setYear(e.target.value)}>
                  {YEARS.map(y=><option key={y}>{y}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div>
            <div className="text-xs font-bold text-slate-700 uppercase tracking-widest mb-3">Budgeted Numbers</div>
            <div className="space-y-2">
              {[[true,"Carry over from previous season","Pre-fill with the same budget — good for recurring programs"],
                [false,"Start fresh","Clear budgeted numbers so you enter new estimates"]].map(([val,title,desc])=>(
                <div key={String(val)} onClick={()=>setCarry(val)}
                  className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition ${carry===val?"border-blue-400 bg-blue-50":"border-slate-200 hover:border-gray-200"}`}>
                  <div className={`mt-0.5 w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center ${carry===val?"border-blue-500 bg-blue-500":"border-gray-200"}`}>
                    {carry===val&&<div className="w-1.5 h-1.5 rounded-full bg-white"/>}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-800">{title}</div>
                    <div className="text-xs text-slate-700 mt-0.5">{desc}</div>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-700 mt-3">Actuals always start empty on a duplicate.</p>
          </div>
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-3">
          <button onClick={onCancel} className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg hover:bg-gray-200">Cancel</button>
          <button disabled={carry===null} onClick={()=>onConfirm({season,year,carry})}
            className="px-5 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-40 transition"
            style={{backgroundColor:"#5C462B"}}>Duplicate Program</button>
        </div>
      </div>
    </div>
  );
}

// ─── Bulk Duplicate Modal ─────────────────────────────────────────────────────
function BulkDupModal({programs,onConfirm,onCancel}) {
  const [selected,setSelected] = useState({});
  const [season,setSeason]     = useState("Summer");
  const [year,setYear]         = useState("2026");
  const [carry,setCarry]       = useState(true);
  const toggle = id => setSelected(s=>({...s,[id]:!s[id]}));
  const allOn  = programs.length>0 && programs.every(p=>selected[p.id]);
  const toggleAll = () => {
    if(allOn) setSelected({});
    else setSelected(Object.fromEntries(programs.map(p=>[p.id,true])));
  };
  const count = Object.values(selected).filter(Boolean).length;
  const sel = "rounded border border-slate-200 px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{background:"rgba(15,23,42,0.5)"}}>
      <div className="bg-white rounded shadow-2xl w-full max-w-lg flex flex-col max-h-[90vh]">
        <div className="px-6 py-5 border-b border-slate-100">
          <div className="text-base font-bold font-semibold">Bulk Season Rollover</div>
          <div className="text-sm text-slate-700 mt-0.5">Select programs to copy to a new season</div>
        </div>
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap gap-4 items-end">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">New Season</label>
            <select className={sel} value={season} onChange={e=>setSeason(e.target.value)}>
              {SEASONS.map(s=><option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Year</label>
            <select className={sel} value={year} onChange={e=>setYear(e.target.value)}>
              {YEARS.map(y=><option key={y}>{y}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Budget</label>
            <select className={sel} value={carry?"carry":"fresh"} onChange={e=>setCarry(e.target.value==="carry")}>
              <option value="carry">Carry over</option>
              <option value="fresh">Start fresh</option>
            </select>
          </div>
        </div>
        <div className="overflow-y-auto flex-1">
          <div className="px-6 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-3">
            <input type="checkbox" checked={allOn} onChange={toggleAll} className="rounded"/>
            <span className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Select All ({programs.length})</span>
          </div>
          {programs.map(p=>(
            <div key={p.id} onClick={()=>toggle(p.id)}
              className={`px-6 py-3 flex items-center gap-3 border-b border-slate-50 cursor-pointer hover:bg-gray-200 ${selected[p.id]?"bg-blue-50":""}`}>
              <input type="checkbox" checked={!!selected[p.id]} onChange={()=>toggle(p.id)} className="rounded" onClick={e=>e.stopPropagation()}/>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-slate-800 truncate">{p.name}</div>
                <div className="text-xs text-slate-700">{p.area} — {p.season} FY {toFY(p.year)} — {p.staff_name}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-between items-center">
          <span className="text-sm text-slate-700">{count} selected</span>
          <div className="flex gap-3">
            <button onClick={onCancel} className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg hover:bg-gray-200">Cancel</button>
            <button disabled={count===0} onClick={()=>onConfirm({ids:Object.keys(selected).filter(id=>selected[id]),season,year,carry})}
              className="px-5 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-40 transition"
              style={{backgroundColor:"#00A9CE"}}>Copy {count>0?count:""} Program{count!==1?"s":""}</button>
          </div>
        </div>
      </div>
    </div>
  );
}


// ─── Multi-select Filter Bar ──────────────────────────────────────────────────
// Each filter is a Set of selected values. Empty Set = "All" (no filter applied)
function MultiFilter({filters, onChange, counts}) {
  // filters: { staff: Set, area: Set, season: Set, year: Set }
  // counts: { staff:[...], area:[...], season:[...], year:[...] }
  const [open, setOpen] = useState(null); // which dropdown is open

  function toggle(key, val) {
    const next = new Set(filters[key]);
    if (next.has(val)) next.delete(val); else next.add(val);
    onChange(key, next);
  }

  function clearAll() {
    onChange('staff', new Set());
    onChange('area',  new Set());
    onChange('season',new Set());
    onChange('year',  new Set());
  }

  const anyActive = ['staff','area','season','year'].some(k => filters[k].size > 0);

  const LABELS = {staff:'Staff', area:'Area', season:'Season', year:'Year'};

  function label(key) {
    const sel = filters[key];
    if (sel.size === 0) return key==='year' ? 'All Years' : LABELS[key];
    if (sel.size === 1) {
      const v = [...sel][0];
      return key === 'year' ? `FY ${v}` : v;
    }
    return `${LABELS[key]} (${sel.size})`;
  }

  return (
    <div className="bg-white rounded-lg shadow-sm px-4 py-3 flex flex-wrap gap-2 items-center relative">
      {['staff','area','season','year'].map(key => (
        <div key={key} className="relative">
          <button
            onClick={() => setOpen(open === key ? null : key)}
            aria-expanded={open===key}
            aria-label={`Filter by ${LABELS[key]}`}
            className="flex items-center gap-1.5 text-sm rounded-lg border px-3 py-1.5 transition"
            style={filters[key].size > 0
              ? {background:'#00A9CE', color:'white', borderColor:'#00A9CE'}
              : {background:'white', color:'#64748b', borderColor:'#e2e8f0'}}>
            <span>{label(key)}</span>
            <span style={{fontSize:'9px', opacity:.7}}>{open===key?'▲':'▼'}</span>
          </button>
          {open === key && (
            <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded shadow-sm z-30 min-w-48 py-1 max-h-64 overflow-y-auto">
              {key==='year'&&(
                <button onClick={()=>onChange('year',new Set())}
                  className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-left hover:bg-gray-200 transition border-b border-slate-100"
                  style={{color:filters.year.size===0?'#00A9CE':'#374151'}}>
                  <span className="w-4 h-4 rounded border flex items-center justify-center shrink-0 text-xs"
                    style={filters.year.size===0?{background:'#00A9CE',borderColor:'#00A9CE',color:'white'}:{borderColor:'#d1d5db'}}>
                    {filters.year.size===0?'✓':''}
                  </span>
                  <span className={filters.year.size===0?'font-semibold':''}>All Years</span>
                </button>
              )}
              {counts[key].map(opt => {
                const sel = filters[key].has(opt);
                const disp = key === 'year' ? `FY ${opt}` : opt;
                return (
                  <button key={opt} onClick={() => toggle(key, opt)}
                    className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-left hover:bg-gray-200 transition"
                    style={{color: sel ? '#00A9CE' : '#374151'}}>
                    <span className="w-4 h-4 rounded border flex items-center justify-center shrink-0 text-xs"
                      style={sel ? {background:'#00A9CE', borderColor:'#00A9CE', color:'white'} : {borderColor:'#d1d5db'}}>
                      {sel ? '✓' : ''}
                    </span>
                    <span className={sel ? 'font-semibold' : ''}>{disp}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
      {anyActive && (
        <button onClick={clearAll}
          className="text-xs text-slate-700 hover:text-slate-700 font-medium px-1">
          Clear all
        </button>
      )}
      {/* click outside to close */}
      {open && <div className="fixed inset-0 z-20" onClick={() => setOpen(null)}/>}
    </div>
  );
}

// ─── Dashboard (Staff View — unchanged from original) ─────────────────────────
function StaffDashboard({programs,staffName,onEdit,onAddProgram}) {
  // Default to filtering by own name so staff see their programs immediately
  const [filters,setFilters] = useState({staff:new Set([staffName].filter(Boolean)),area:new Set(),season:new Set(),year:new Set()});
  useEffect(()=>{
    if(!programs.length) return;
    const currentFY=(()=>{const d=new Date();const y=d.getMonth()>=DISTRICT_CONFIG.fyStartMonth?d.getFullYear():d.getFullYear()-1;return `${String(y).slice(-2)}-${String(y+1).slice(-2)}`;})();
    const years=[...new Set(programs.filter(p=>!p.is_archived&&p.staff_name===staffName).map(p=>toFY(p.year)).filter(Boolean))].sort().reverse();
    const defaultFY = years.includes(currentFY) ? currentFY : (years[0]||currentFY);
    setFilters(f=>({...f,year:new Set([defaultFY])}));
  },[]); 
  const [dv,setDv]           = useState("summary");
  const [showReport,setShowReport] = useState(false);

  function onFilterChange(key, val) { setFilters(f=>({...f,[key]:val})); }

  const allStaff   = [...new Set(programs.map(p=>p.staff_name).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const allAreas   = [...new Set(programs.map(p=>p.area))];
  const allYears   = [...YEARS];
  const allSeasons = [...SEASONS];

  const vis  = programs
    .filter(p=>!p.is_archived)
    .filter(p=>filters.staff.size===0||filters.staff.has(p.staff_name))
    .filter(p=>filters.area.size===0||filters.area.has(p.area))
    .filter(p=>filters.year.size===0||filters.year.has(toFY(p.year)))
    .filter(p=>filters.season.size===0||filters.season.has(p.season));

  const kpis    = useMemo(()=>vis.map(p=>({...p,...calcKPIs(p)})),[vis]);
  const avgFill = kpis.length ? kpis.reduce((a,p)=>a+p.fillRate,0)/kpis.length : 0;
  const avgCR   = kpis.length ? kpis.reduce((a,p)=>a+p.costRecovery,0)/kpis.length : 0;
  const surplus = kpis.reduce((a,p)=>a+p.profitLoss,0);
  const antRev  = kpis.reduce((a,p)=>a+p.antRevenue,0);
  const actRev  = kpis.reduce((a,p)=>a+p.revenue,0);
  const antEnr  = vis.reduce((a,p)=>a+(p.ant_enrollment||0),0);
  const actEnr  = vis.reduce((a,p)=>a+(p.act_enrollment||0),0);
  const antCost = kpis.reduce((a,p)=>a+p.antTotal,0);
  const actCost = kpis.reduce((a,p)=>a+p.totalCost,0);
  const healthy  = kpis.filter(p=>p.status==="Healthy").length;
  const monitor  = kpis.filter(p=>p.status==="Monitor").length;
  const redesign = kpis.filter(p=>p.status==="Needs Redesign").length;
  const low50    = kpis.filter(p=>p.costRecovery<0.5).length;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <MultiFilter filters={filters} onChange={onFilterChange}
          counts={{staff:allStaff,area:allAreas,season:allSeasons,year:allYears}}/>
        <div className="flex gap-2 justify-end">
          <button onClick={()=>exportCSV(vis)} className="text-xs font-semibold px-3 py-2 rounded border border-slate-200 text-slate-700 hover:bg-gray-200 transition whitespace-nowrap">↓ Export CSV</button>
          <button onClick={()=>setShowReport(true)} className="text-xs font-semibold px-3 py-2 rounded transition whitespace-nowrap text-white" style={{backgroundColor:"#00A9CE"}}>⬜ Season Report</button>
        </div>
      </div>
      {showReport&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{background:"rgba(15,23,42,0.7)"}}>
          <div className="bg-white rounded shadow-2xl w-full max-w-sm p-6 text-center space-y-4">
            <div className="text-base font-bold font-semibold">Season Performance Report</div>
            <div className="text-sm text-slate-700">This will open your browser's print dialog. Choose "Save as PDF" to export.</div>
            <div className="text-xs text-slate-700">{vis.length} programs with current filters applied</div>
            <div className="flex gap-3 justify-center pt-2">
              <button onClick={()=>setShowReport(false)} className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg hover:bg-gray-200">Cancel</button>
              <button onClick={()=>{ setShowReport(false); printSeasonReport(vis, `${[...filters.staff].join(", ")||"All Staff"} · ${[...filters.area].join(", ")||"All Areas"} · ${[...filters.season].join(", ")||"All Seasons"} · ${[...filters.year].map(y=>`FY ${y}`).join(", ")||"All Years"}`); }}
                className="px-5 py-2 text-sm font-semibold text-white rounded-lg" style={{backgroundColor:"#00A9CE"}}>Save as PDF</button>
            </div>
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KCard label="Programs"                value={vis.length}      accent="#00A9CE"/>
        <KCard label="Avg Fill Rate"           value={pct(avgFill)}    accent="#00A9CE"/>
        <KCard label="Avg Cost Recovery"       value={pct(avgCR)}      accent="#00A9CE"/>
        <KCard label="Total Net Profit/(Loss)" value={dollar(surplus)} accent={surplus>=0?"#84BD00":"#E35205"}/>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KCard label="Healthy"            value={healthy}  sub="programs" accent="#84BD00"/>
        <KCard label="Monitor"            value={monitor}  sub="programs" accent="#F6AB00"/>
        <KCard label="Needs Redesign"     value={redesign} sub="programs" accent="#E35205"/>
        <KCard label="Below 50% Recovery" value={low50}    sub="programs" accent="#f97316"/>
      </div>
      <div className="bg-white rounded-lg shadow-sm p-5 space-y-5">
        <h3 className="font-bold text-slate-800 text-sm">Program Snapshot: Budgeted vs Actual</h3>
        <PBar label="Total Revenue"      actual={actRev}  budget={antRev}  ff={v=>dollar(v)}/>
        <PBar label="Total Enrollment"   actual={actEnr}  budget={antEnr}  ff={v=>v.toString()}/>
        <PBar label="Total Program Cost" actual={actCost} budget={antCost} ff={v=>dollar(v)} inv/>
      </div>
      <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 flex-wrap gap-2">
          <h2 className="font-bold text-slate-800 text-sm">Program Detail</h2>
          <div className="flex gap-1">
            {[["summary","Summary"],["variances","Variances"],["progress","Progress"]].map(([v,l])=>(
              <button key={v} onClick={()=>setDv(v)}
                className={`text-xs px-3 py-1.5 rounded font-medium transition ${dv===v?"text-white":"bg-gray-200 text-slate-700 hover:bg-slate-200"}`}
                style={dv===v?{backgroundColor:"#00A9CE"}:{}}>{l}</button>
            ))}
          </div>
        </div>
        {vis.length===0 ? (
          <div className="p-8 text-center text-slate-700 text-sm">No programs yet. <button onClick={onAddProgram} className=" font-semibold underline">Add a program.</button></div>
        ) : dv==="summary" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                {["Program","Staff","Area","Season","Fill Rate","Cost Recovery","Net P/(L)","Total Cost","Waitlist","Trend","NPS","Status",""].map(h=>(
                  <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>
                ))}
              </tr></thead>
              <tbody>{kpis.map((p,i)=>(
                <tr key={p.id} className={`border-t border-slate-50 hover:opacity-90 ${p.status==="Needs Redesign"?"bg-red-50":p.status==="Monitor"?"bg-amber-50":"bg-white"}`}>
                  <td className="px-3 py-2.5 font-semibold text-slate-800">
                    <button onClick={()=>onEdit(p)} className="hover:text-blue-600 hover:underline text-left">{p.name}</button>
                    {(()=>{
                      const svt=getSvcTarget(p.service_category,p.costRecovery);
                      if(!svt||!p.hasActuals||p.costRecovery>=svt.min) return null;
                      const enrollment=p.act_enrollment||0;
                      const targetRev=p.totalCost*svt.min;
                      const currentFee=p.fee>0?p.fee:(enrollment>0?p.revenue/enrollment:null);
                      const sugFee=enrollment>0?targetRev/enrollment:null;
                      const gap=sugFee!=null&&currentFee!=null?sugFee-currentFee:null;
                      if(!gap||gap<=0) return null;
                      return <span className="ml-2 text-xs font-semibold px-1.5 py-0.5 rounded" style={{background:"#FEF4DC",color:"#8A5E00"}}>+{dollar(Math.ceil(gap))}/person needed</span>;
                    })()}
                  </td>
                  <td className="px-3 py-2.5 text-slate-700 text-xs">{p.staff_name}</td>
                  <td className="px-3 py-2.5 text-slate-700">{p.area}</td>
                  <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{p.season} FY {toFY(p.year)}</td>
                  <td className="px-3 py-2.5 font-mono">{pct(p.fillRate)}</td>
                  <td className="px-3 py-2.5 font-mono">{pct(p.costRecovery)}</td>
                  <td className={`px-3 py-2.5 font-mono font-semibold ${p.profitLoss>=0?"text-green-700":"text-red-600"}`}>{dollar(p.profitLoss)}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-700">{dollar(p.totalCost)}</td>
                  <td className="px-3 py-2.5 text-slate-700">{p.waitlist||0}</td>
                  <td className="px-3 py-2.5 text-slate-700">{p.trend}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">
                    {p.nps>0?<span className="font-bold" style={{color:p.nps>=50?"#84BD00":p.nps>=0?"#F6AB00":"#E35205"}}>{p.nps}</span>:<span className="text-slate-400">—</span>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <Badge status={p.status}/>
                    
                  </td>
                  <td className="px-3 py-2.5"><button onClick={()=>onEdit(p)} className="text-xs text-slate-700 hover:text-slate-800 font-medium">Edit</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : dv==="variances" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                  <th className="px-3 py-2 text-left font-semibold">Program</th>
                  <th className="px-3 py-2 text-center font-semibold" colSpan={3}>Enrollment</th>
                  <th className="px-3 py-2 text-center font-semibold border-l border-slate-200" colSpan={3}>Revenue</th>
                  <th className="px-3 py-2 text-center font-semibold border-l border-slate-200" colSpan={3}>Total Cost</th>
                  <th className="px-3 py-2 text-center font-semibold border-l border-slate-200" colSpan={3}>Cost Recovery</th>
                  <th className="px-3 py-2 text-center font-semibold border-l border-slate-200" colSpan={3}>Net Profit/(Loss)</th>
                </tr>
                <tr className="bg-slate-50 text-xs text-slate-400 uppercase">
                  <th className="px-3 py-1"/>
                  <th className="px-2 py-1 text-center">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                  <th className="px-2 py-1 text-center border-l border-slate-200">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                  <th className="px-2 py-1 text-center border-l border-slate-200">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                  <th className="px-2 py-1 text-center border-l border-slate-200">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                  <th className="px-2 py-1 text-center border-l border-slate-200">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                </tr>
              </thead>
              <tbody>{kpis.map((p,i)=>(
                <tr key={p.id} className={`border-t border-slate-50 hover:bg-gray-200 ${i%2===0?"bg-white":"bg-slate-50/50"}`}>
                  <td className="px-3 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                    <button onClick={()=>onEdit(p)} className="hover:text-blue-600 hover:underline text-left">{p.name}</button>
                    {!p.hasActuals&&!p.is_archived&&(
                      <span className="ml-2 text-xs px-1.5 py-0.5 rounded font-semibold" style={{background:"#FEF4DC",color:"#8A5E00"}}>Budgeted Only</span>
                    )}

                    {(()=>{
                      const svt=getSvcTarget(p.service_category,p.costRecovery);
                      if(!svt||!p.hasActuals||p.costRecovery>=svt.min) return null;
                      const enrollment=p.act_enrollment||0;
                      const targetRev=p.totalCost*svt.min;
                      const currentFee=p.fee>0?p.fee:(enrollment>0?p.revenue/enrollment:null);
                      const sugFee=enrollment>0?targetRev/enrollment:null;
                      const gap=sugFee!=null&&currentFee!=null?sugFee-currentFee:null;
                      if(!gap||gap<=0) return null;
                      return <span className="ml-2 text-xs font-semibold px-1.5 py-0.5 rounded" style={{background:"#FAE8D8",color:"#E35205"}}>+{dollar(Math.ceil(gap))}/person needed</span>;
                    })()}
                  </td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs">{p.ant_enrollment}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{p.act_enrollment}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varEnr)}`}>{vNum(p.varEnr)}</td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs border-l border-slate-100">{dollar(p.antRevenue)}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{dollar(p.revenue)}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varRev)}`}>{vDollar(p.varRev)}</td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs border-l border-slate-100">{dollar(p.antTotal)}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{dollar(p.totalCost)}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varCost,true)}`}>{vDollar(p.varCost)}</td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs border-l border-slate-100">{pct(p.antCR)}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{pct(p.costRecovery)}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varCR)}`}>{vPct(p.varCR)}</td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs border-l border-slate-100">{dollar(p.antProfit)}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{dollar(p.profitLoss)}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varProfit)}`}>{vDollar(p.varProfit)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : (
          <div className="p-4 space-y-5">{kpis.map(p=>(
            <div key={p.id} className="border border-slate-100 rounded-lg p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <button onClick={()=>onEdit(p)} className="font-semibold text-slate-800 hover:text-blue-600 hover:underline text-left">{p.name}</button>
                  <div className="text-xs text-slate-700">{p.area} - {p.season} FY {toFY(p.year)}</div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge status={p.status}/>
                  
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <PBar label="Enrollment"  actual={p.act_enrollment} budget={p.ant_enrollment} ff={v=>v.toString()}/>
                <PBar label="Revenue"     actual={p.revenue}        budget={p.antRevenue}      ff={v=>dollar(v)}/>
                <PBar label="Total Cost"  actual={p.totalCost}      budget={p.antTotal}        ff={v=>dollar(v)} inv/>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <PBar label="Cost Recovery"     actual={p.costRecovery*100} budget={p.antCR*100} ff={v=>`${v.toFixed(1)}%`}/>
                <PBar label="Net Profit/(Loss)" actual={p.profitLoss}       budget={p.antProfit} ff={v=>dollar(v)}/>
              </div>
            </div>
          ))}</div>
        )}
      </div>
      <div className="bg-white rounded-lg shadow-sm p-4">
        <h3 className="font-bold text-slate-800 text-sm mb-3">Status Guide</h3>
        <div className="space-y-2 text-sm">
          <div className="flex items-center gap-3"><Badge status="Healthy"/><span className="text-slate-700">70%+ fill rate and 100%+ cost recovery</span></div>
          <div className="flex items-center gap-3"><Badge status="Monitor"/><span className="text-slate-700">60-69.9% fill rate or approaching targets</span></div>
          <div className="flex items-center gap-3"><Badge status="Needs Redesign"/><span className="text-slate-700">Below 60% fill rate or below 50% cost recovery</span></div>
        </div>
      </div>
    </div>
  );
}

// ─── Dashboard (Manager View — full analytics) ────────────────────────────────
// ─── Section Header (shared by ManagerDashboard) ─────────────────────────────
function SectionHeader({id,title,sub,badge,collapsed,onToggle}) {
  const open = !collapsed[id];
  return(
    <button onClick={()=>onToggle(id)}
      className="w-full px-4 py-3 flex items-center justify-between text-left transition"
      style={{background:"#ffffff",borderBottom:"1px solid rgba(92,70,43,0.10)",borderLeft:"3px solid #00A9CE"}}>
      <div>
        <div className="flex items-center gap-2">
          <h3 className="font-bold text-xs uppercase" style={{letterSpacing:"0.12em",color:"#5C462B"}}>{title}</h3>
          {badge&&<span className="text-xs font-semibold px-2 py-0.5" style={{background:"rgba(0,169,206,0.10)",color:"#00A9CE",borderRadius:"20px"}}>{badge}</span>}
        </div>
        {sub&&<p className="text-xs mt-0.5" style={{color:"#6B5744"}}>{sub}</p>}
      </div>
      <span className="text-xs font-bold ml-4 shrink-0" style={{color:"#00A9CE",transform:open?"rotate(180deg)":"rotate(0deg)",display:"inline-block",transition:"transform .2s"}}>▼</span>
    </button>
  );
}

// ─── Needs Attention Accordion ───────────────────────────────────────────────
function NeedsAttentionQueue({programs,onEdit}){
  const [open,setOpen]=useState(false);
  return(
    <div className="border border-red-200 rounded-lg overflow-hidden">
      <button onClick={()=>setOpen(o=>!o)}
        className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left"
        style={{backgroundColor:"#E35205"}}>
        <div className="flex items-center gap-2">
          <span className="text-white text-sm">⚠</span>
          <span className="text-xs font-bold uppercase tracking-widest text-white">
            Needs Attention — {programs.length} Program{programs.length!==1?"s":""}
          </span>
          {programs.filter(p=>p.status==="Needs Redesign").length>0&&(
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-900 text-red-200">
              {programs.filter(p=>p.status==="Needs Redesign").length} Needs Redesign
            </span>
          )}
          {programs.filter(p=>p.status==="Monitor").length>0&&(
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-800 text-amber-200">
              {programs.filter(p=>p.status==="Monitor").length} Monitor
            </span>
          )}
        </div>
        <span className="text-white font-bold shrink-0" style={{fontSize:"10px",display:"inline-block",transform:open?"rotate(180deg)":"rotate(0deg)",transition:"transform .2s"}}>▼</span>
      </button>
      {open&&(
        <div className="divide-y divide-gray-300">
          {programs.map(p=>(
            <div key={p.id} className="px-4 py-2.5 flex items-center justify-between gap-4"
              style={{background: p.status==="Needs Redesign"?"#FDF0E6":"#FFFBF0"}}>
              <div className="flex-1 min-w-0">
                <button onClick={()=>onEdit(p)} className="text-sm font-semibold text-slate-800 hover:text-blue-600 hover:underline text-left truncate block">{p.name}</button>
                <div className="text-xs text-slate-700">{p.area} — {p.season} FY {toFY(p.year)} — {p.staff_name}</div>
              </div>
              <div className="hidden sm:flex gap-4 text-xs font-mono shrink-0">
                <span className="text-slate-700">Fill: <span className={p.fillRate<0.6?"text-red-600 font-bold":""}>{pct(p.fillRate)}</span></span>
                <span className="text-slate-700">Recovery: <span className={p.costRecovery<0.5?"text-red-600 font-bold":""}>{pct(p.costRecovery)}</span></span>
                <span className={p.trend==="Declining"?" font-semibold":"text-slate-700"}>{p.trend}</span>
              </div>
              <Badge status={p.status}/>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ManagerDashboard({programs,staffName,onEdit,onAddProgram}) {
  const [filters,setFilters] = useState({staff:new Set(),area:new Set(),season:new Set(),year:new Set()});
  // Default to latest year that has actual program data once programs load
  useEffect(()=>{
    if(!programs.length) return;
    const currentFY=(()=>{const d=new Date();const y=d.getMonth()>=DISTRICT_CONFIG.fyStartMonth?d.getFullYear():d.getFullYear()-1;return `${String(y).slice(-2)}-${String(y+1).slice(-2)}`;})();
    const years=[...new Set(programs.filter(p=>!p.is_archived).map(p=>toFY(p.year)).filter(Boolean))].sort().reverse();
    // Default to current calendar FY if it has data; otherwise latest year with data
    const defaultFY = years.includes(currentFY) ? currentFY : (years[0]||currentFY);
    setFilters(f=>({...f,year:new Set([defaultFY])}));
  },[]); 
  function onFilterChange(key,val){setFilters(f=>({...f,[key]:val}));}

  useEffect(()=>{
    if(!programs.length) return;
    setFilters(f=>{
      if(f.year.size>0) return f;
      const d=new Date(); const y=d.getMonth()>=DISTRICT_CONFIG.fyStartMonth?d.getFullYear():d.getFullYear()-1;
      const currentFY=`${String(y).slice(-2)}-${String(y+1).slice(-2)}`;
      const years=[...new Set(programs.filter(p=>!p.is_archived).map(p=>toFY(p.year)).filter(Boolean))].sort().reverse();
      const defaultFY=years.includes(currentFY)?currentFY:(years[0]||currentFY);
      return {...f,year:new Set([defaultFY])};
    });
  },[programs]);
  const [capitalPct,setCapitalPct] = useState(5);
  const [capitalYear,setCapitalYear] = useState("all");

  const [collapsed,setCollapsed] = useState({topbottom:true,rpp:true,capacity:true,classmix:true,workload:true,snapshot:true,areabreakdown:true,nps:true,programdetail:false,highdemand:true});
  function toggleSection(id){setCollapsed(s=>({...s,[id]:!s[id]}));}
  // SectionHeader hoisted to module level — see below ManagerDashboard
  const [dv,setDv]           = useState("summary");
  const [sort,setSort]       = useState({col:"name",dir:1});
  const [pdSearch,setPdSearch]   = useState("");
  const [pdArea,setPdArea]       = useState("all");
  const [pdStaff,setPdStaff]     = useState("all");
  const [pdSeason,setPdSeason]   = useState("all");
  const [showReport,setShowReport] = useState(false);

  const allStaff   = [...new Set(programs.map(p=>p.staff_name).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const allAreas   = [...new Set(programs.map(p=>p.area))];
  const allYears   = [...YEARS];
  const allSeasons = [...SEASONS];

  const vis  = programs
    .filter(p=>!p.is_archived)
    .filter(p=>filters.staff.size===0||filters.staff.has(p.staff_name))
    .filter(p=>filters.area.size===0||filters.area.has(p.area))
    .filter(p=>filters.year.size===0||filters.year.has(toFY(p.year)))
    .filter(p=>filters.season.size===0||filters.season.has(p.season));

  const kpis = useMemo(()=>vis.map(p=>({...p,...calcKPIs(p)})),[vis]);

  const sortedKpis = useMemo(()=>[...kpis]
    .filter(p=>pdArea==="all"||p.area===pdArea)
    .filter(p=>pdStaff==="all"||p.staff_name===pdStaff)
    .filter(p=>pdSeason==="all"||p.season===pdSeason)
    .filter(p=>!pdSearch||p.name.toLowerCase().includes(pdSearch.toLowerCase())||(p.staff_name||"").toLowerCase().includes(pdSearch.toLowerCase()))
    .sort((a,b)=>{
      let av=a[sort.col], bv=b[sort.col];
      if(typeof av==="string") av=av.toLowerCase();
      if(typeof bv==="string") bv=bv.toLowerCase();
      return av<bv?-sort.dir:av>bv?sort.dir:0;
    }),[kpis,sort,pdSearch,pdArea,pdStaff,pdSeason]);

  const toggleSort = col => setSort(s=>s.col===col?{col,dir:-s.dir}:{col,dir:1});
  const sortIcon   = col => sort.col===col?(sort.dir===1?"↑":"↓"):"";
  const thCls      = col => `px-3 py-2 text-left font-semibold cursor-pointer hover:text-slate-800 select-none ${sort.col===col?"text-slate-800":""}`;

  // ── Aggregates ──
  const avgFill  = kpis.length ? kpis.reduce((a,p)=>a+p.fillRate,0)/kpis.length : 0;
  const avgCR    = kpis.length ? kpis.reduce((a,p)=>a+p.costRecovery,0)/kpis.length : 0;
  const surplus  = kpis.reduce((a,p)=>a+p.profitLoss,0);
  const antRev   = kpis.reduce((a,p)=>a+p.antRevenue,0);
  const actRev   = kpis.reduce((a,p)=>a+p.revenue,0);
  const antEnr   = vis.reduce((a,p)=>a+(p.ant_enrollment||0),0);
  const actEnr   = vis.reduce((a,p)=>a+(p.act_enrollment||0),0);
  const antCost  = kpis.reduce((a,p)=>a+p.antTotal,0);
  const actCost  = kpis.reduce((a,p)=>a+p.totalCost,0);
  // FT Staff allocation — kpis already filtered by filters.year via vis
  const antFtStaff = kpis.reduce((a,p)=>a+(calcCR(p,"ant_").ftStaff||0),0);
  const actFtStaff = kpis.reduce((a,p)=>a+(calcCR(p,"act_").ftStaff||0),0);
  const ftStaffCount = new Set(kpis.map(p=>p.staff_name).filter(Boolean)).size;
  const ftStaffBudget = ftStaffCount * FT_ANNUAL_SALARY;
  const ftStaffCap60  = ftStaffBudget * 0.60; // 60% allocation target
  const antFtPct  = ftStaffBudget > 0 ? antFtStaff / ftStaffBudget : 0;
  const actFtPct  = ftStaffBudget > 0 ? actFtStaff / ftStaffBudget : 0;
  const healthy  = kpis.filter(p=>p.status==="Healthy").length;
  const monitor  = kpis.filter(p=>p.status==="Monitor").length;
  const redesign = kpis.filter(p=>p.status==="Needs Redesign").length;
  const noActuals= kpis.filter(p=>!p.hasActuals).length;

  // ── Program Snapshot health score (0–100) ──
  // Health Score: fill rate (30%) + cost recovery vs target (30%) +
  //   program status (20%) + participation trend (10%) + waitlist demand (10%)
  const totalPL     = kpis.reduce((a,p)=>a+(p.profitLoss||0),0);
  const totalCosts  = kpis.reduce((a,p)=>a+(p.totalCost||0),0);
  const plSignalMgr = totalPL>=0 ? 1 : Math.max(0, 1+(totalPL/(Math.max(totalCosts,1)*0.5)));
  const healthScore = kpis.length
    ? Math.round((Math.min(avgCR,2)/2*0.40 + avgFill*0.35 + plSignalMgr*0.15 + (healthy/kpis.length)*0.10)*100)
    : 0;
  const healthColor = healthScore>=75?"#84BD00":healthScore>=50?"#F6AB00":"#E35205";

  // ── Needs attention queue — Needs Redesign and Monitor only, no cap ──
  const needsAttention = kpis
    .filter(p=>p.status==="Needs Redesign"||p.status==="Monitor")
    .sort((a,b)=>{
      // Needs Redesign first, then Monitor; within each group sort by fill rate ascending
      if(a.status!==b.status) return a.status==="Needs Redesign"?-1:1;
      return a.fillRate-b.fillRate;
    });

  // ── Waitlist demand signal ──
  const totalWaitlist  = vis.reduce((a,p)=>a+(p.waitlist||0),0);
  const totalCapacity  = vis.reduce((a,p)=>a+(p.ant_capacity||0),0);
  const waitlistPct    = totalCapacity>0 ? totalWaitlist/totalCapacity : 0;
  const highDemand     = kpis
    .filter(p=>(p.waitlist||0)>0)
    .sort((a,b)=>(b.waitlist||0)-(a.waitlist||0))
    .slice(0,5);

  // ── Revenue per participant ──
  const totalActEnr = vis.reduce((a,p)=>a+(p.act_enrollment||0),0);
  const revPerPart  = totalActEnr>0 ? actRev/totalActEnr : 0;
  const rppByArea   = useMemo(()=>{
    const map={};
    kpis.forEach(p=>{
      const enr=p.act_enrollment||0; const rev=p.revenue||0;
      if(!map[p.area]) map[p.area]={area:p.area,rev:0,enr:0};
      map[p.area].rev+=rev; map[p.area].enr+=enr;
    });
    return Object.values(map).map(r=>({...r,rpp:r.enr>0?r.rev/r.enr:0})).sort((a,b)=>b.rpp-a.rpp);
  },[kpis]);

  // ── NPS summary ──
  const withNPS   = kpis.filter(p=>p.nps&&p.nps>0);
  const avgNPS    = withNPS.length ? Math.round(withNPS.reduce((a,p)=>a+(p.nps||0),0)/withNPS.length) : null;
  const lowNPS    = withNPS.filter(p=>p.nps<50).sort((a,b)=>a.nps-b.nps).slice(0,5);
  const npsByArea = useMemo(()=>{
    const map={};
    withNPS.forEach(p=>{
      if(!map[p.area]) map[p.area]={area:p.area,sum:0,count:0};
      map[p.area].sum+=p.nps; map[p.area].count++;
    });
    return Object.values(map).map(r=>({...r,avg:Math.round(r.sum/r.count)})).sort((a,b)=>b.avg-a.avg);
  },[withNPS]);

  // ── Workload by staff ──
  const workloadByStaff = useMemo(()=>{
    const map={};
    const addEntry=(name,wlPct,progName,type)=>{
      if(!name) return;
      if(!map[name]) map[name]={name,totalWL:0,count:0,programs:[]};
      map[name].totalWL+=wlPct; map[name].count++;
      map[name].programs.push({name:progName,wlPct,type:type||"Custom"});
    };
    kpis.forEach(p=>{
      const typePct=p.ant_program_type&&p.ant_program_type!=="Custom"?(PROGRAM_TYPES.find(t=>t.label===p.ant_program_type)?.pct||0)*100:0;
      const coWL=parseFloat(p.co_staff_workload_pct)||0;
      // Total workload = ant_custom_workload (or typePct). Split between primary and co-staff.
      // Primary gets (total - co_staff share), co-staff gets co_staff_workload_pct.
      const totalWL=parseFloat(p.ant_custom_workload)>0 ? parseFloat(p.ant_custom_workload) : typePct;
      const primaryWL=Math.max(0, totalWL - coWL);
      addEntry(p.staff_name||"Unknown",primaryWL,p.name,p.ant_program_type);
      if(p.co_staff_name&&coWL>0) addEntry(p.co_staff_name,coWL,p.name+" (co-staff)",p.ant_program_type);
    });
    return Object.values(map).sort((a,b)=>b.totalWL-a.totalWL);
  },[kpis])

  // ── Classification mix ──
  const classMix = useMemo(()=>{
    const map={};
    kpis.forEach(p=>{
      const c=p.classification||"Unknown";
      if(!map[c]) map[c]={label:c,count:0,revenue:0,cost:0,profit:0};
      map[c].count++; map[c].revenue+=p.revenue; map[c].cost+=p.totalCost; map[c].profit+=p.profitLoss;
    });
    return Object.values(map).sort((a,b)=>b.count-a.count);
  },[kpis]);
  const classMixColors = {"Community Driven":"#00A9CE","Revenue Driven":"#84BD00","Both":"#F6AB00","Unknown":"#94a3b8"};

  // ── Subsidy burden ──
  const subsidyBurden = kpis.reduce((a,p)=>a+Math.max(0,-p.profitLoss),0);

  // ── Prior season lookup (same name + area, year-1 or prev season ordering) ──
  const SEASON_ORDER = ["Spring","Summer","Fall","Winter","All Year"];
  const priorMap = useMemo(()=>{
    const map={};
    // Build lookup: for each program in full `programs` array, key = name|area
    // Pick the most recent prior program that isn't itself
    kpis.forEach(cur=>{
      const candidates = programs.filter(p=>
        p.id!==cur.id &&
        p.name===cur.name &&
        p.area===cur.area &&
        (toCalYear(p.year)<toCalYear(cur.year) ||
         (toCalYear(p.year)===toCalYear(cur.year) && SEASON_ORDER.indexOf(p.season)<SEASON_ORDER.indexOf(cur.season)))
      );
      if(!candidates.length) return;
      // pick closest prior
      const sorted = candidates.sort((a,b)=>{
        const ay=toCalYear(a.year),by2=toCalYear(b.year),cy=toCalYear(cur.year);
        const as2=SEASON_ORDER.indexOf(a.season),bs=SEASON_ORDER.indexOf(b.season),cs=SEASON_ORDER.indexOf(cur.season);
        const adiff = (cy-ay)*10+(cs-as2);
        const bdiff = (cy-by2)*10+(cs-bs);
        return adiff-bdiff;
      });
      const prior = sorted[0];
      const pk = calcKPIs(prior);
      map[cur.id]={
        fillDelta: cur.fillRate - pk.fillRate,
        crDelta:   cur.costRecovery - pk.costRecovery,
        label:     `${prior.season} ${prior.year}`,
      };
    });
    return map;
  },[kpis,programs]);

  // ── Top/Bottom performers ──
  const byFill   = [...kpis].sort((a,b)=>b.fillRate-a.fillRate);
  const byCR     = [...kpis].sort((a,b)=>b.costRecovery-a.costRecovery);
  const top3Fill = byFill.slice(0,3);
  const bot3Fill = byFill.slice(-3).reverse();
  const top3CR   = byCR.slice(0,3);
  const bot3CR   = byCR.slice(-3).reverse();

  // ── Area rollup ──
  const areaRollup = useMemo(()=>{
    const map={};
    kpis.forEach(p=>{
      if(!map[p.area]) map[p.area]={area:p.area,count:0,fillSum:0,crSum:0,profit:0,waitlist:0,capacity:0};
      map[p.area].count++; map[p.area].fillSum+=p.fillRate; map[p.area].crSum+=p.costRecovery;
      map[p.area].profit+=p.profitLoss; map[p.area].waitlist+=(p.waitlist||0); map[p.area].capacity+=(p.ant_capacity||0);
    });
    return Object.values(map).map(r=>({...r,avgFill:r.fillSum/r.count,avgCR:r.crSum/r.count})).sort((a,b)=>b.avgFill-a.avgFill);
  },[kpis]);


  return (
    <div className="space-y-6">

      {/* ── Filters + Export ── */}
      <div className="space-y-2">
        <MultiFilter filters={filters} onChange={onFilterChange}
          counts={{staff:allStaff,area:allAreas,season:allSeasons,year:allYears}}/>
        <div className="flex gap-2 justify-end">
          <button onClick={()=>exportCSV(vis)} className="text-xs font-semibold px-3 py-2 rounded border border-slate-200 text-slate-700 hover:bg-gray-200 transition whitespace-nowrap">↓ Export CSV</button>
          <button onClick={()=>setShowReport(true)} className="text-xs font-semibold px-3 py-2 rounded transition whitespace-nowrap text-white" style={{backgroundColor:"#00A9CE"}}>⬜ Season Report</button>
        </div>
      </div>
      {showReport&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{background:"rgba(15,23,42,0.7)"}}>
          <div className="bg-white rounded shadow-2xl w-full max-w-sm p-6 text-center space-y-4">
            <div className="text-base font-bold font-semibold">Season Performance Report</div>
            <div className="text-sm text-slate-700">This will open your browser's print dialog. Choose "Save as PDF" to export.</div>
            <div className="text-xs text-slate-700">Filters applied: {[...filters.staff].join(", ")||"All Staff"} · {[...filters.area].join(", ")||"All Areas"} · {[...filters.season].join(", ")||"All Seasons"} · {[...filters.year].map(y=>`FY ${y}`).join(", ")||"All Years"} · {vis.length} programs</div>
            <div className="flex gap-3 justify-center pt-2">
              <button onClick={()=>setShowReport(false)} className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded-lg hover:bg-gray-200">Cancel</button>
              <button onClick={()=>{ setShowReport(false); printSeasonReport(vis, `${[...filters.staff].join(", ")||"All Staff"} · ${[...filters.area].join(", ")||"All Areas"} · ${[...filters.season].join(", ")||"All Seasons"} · ${[...filters.year].map(y=>`FY ${y}`).join(", ")||"All Years"}`); }}
                className="px-5 py-2 text-sm font-semibold text-white rounded-lg" style={{backgroundColor:"#00A9CE"}}>Save as PDF</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Needs Attention Queue ── */}
      {needsAttention.length>0&&<NeedsAttentionQueue programs={needsAttention} onEdit={onEdit}/>}

      {/* ── Missing actuals alert ── */}
      {noActuals>0&&(
        <div className=" border border-amber-200 rounded-lg px-4 py-3 flex items-center gap-3">
          <span className="text-amber-500 text-lg">⚠</span>
          <span className="text-sm font-bold font-medium">{noActuals} program{noActuals!==1?"s have":" has"} budget data but no actuals entered yet.</span>
        </div>
      )}

      {/* ── KPI Row 1 — headline metrics ── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div style={{borderTop:`3px solid ${healthColor}`}} className="bg-white rounded-lg p-4 shadow-sm">
          <div className="flex items-start justify-between gap-1 mb-1">
            <div className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Health Score</div>
          </div>
          <div className="text-2xl font-bold" style={{color:healthColor}}>{healthScore}<span className="text-sm font-normal text-slate-700">/100</span></div>
          <div className="text-xs text-slate-700 mt-1">Cost recovery (40%) · Fill rate (35%) · Net P/L (15%) · Program mix (10%)</div>
        </div>
        <KCard label="Avg Fill Rate"     value={pct(avgFill)}    accent="#00A9CE" target="≥70%"/>
        <KCard label="Avg Cost Recovery" value={pct(avgCR)}      accent="#00A9CE" target="≥100%"/>
        <KCard label="Total Net P/(L)"   value={dollar(surplus)} accent={surplus>=0?"#84BD00":"#E35205"}/>
        <div style={{borderTop:"3px solid #E35205",background:"#fff1f2"}} className="rounded-lg p-4 shadow-sm border border-red-200">
          <div className="flex items-start justify-between gap-1 mb-1">
            <div className="text-xs font-bold text-red-700 uppercase tracking-wider">⚠ Subsidy</div>
            {actCost>0&&<div className="text-xs font-semibold text-red-400 shrink-0">{pct(subsidyBurden/actCost)} of cost</div>}
          </div>
          <div className="text-2xl font-black text-red-700">{dollar(subsidyBurden)}</div>
          <div className="text-xs text-red-400 mt-0.5">tax dollars supporting programs</div>
        </div>
        <KCard label="Programs"          value={vis.length}      accent="#00A9CE"
          sub={`${noActuals} missing actuals`}/>
      </div>

      {/* ── KPI Row 2 — status distribution ── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KCard label="Healthy"          value={healthy}   sub={`${kpis.length>0?Math.round(healthy/kpis.length*100):0}% of programs`} accent="#84BD00"/>
        <KCard label="Monitor"          value={monitor}   sub={`${kpis.length>0?Math.round(monitor/kpis.length*100):0}% of programs`} accent="#F6AB00"/>
        <KCard label="Needs Redesign"   value={redesign}  sub={`${kpis.length>0?Math.round(redesign/kpis.length*100):0}% of programs`} accent="#E35205"/>
        <KCard label="Missing Actuals"  value={noActuals} sub="programs without actuals" accent="#f97316"/>
      </div>

      {/* ── KPI Row 3 — financial detail ── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KCard label="Total Revenue"     value={dollar(actRev)}    accent="#84BD00"/>
        <KCard label="Total Cost"        value={dollar(actCost)}   accent="#64748b"/>
        <KCard label="Rev / Participant" value={totalActEnr>0?dollar(revPerPart):"—"} sub="portfolio avg" accent="#00A9CE"/>
        <KCard label="Waitlist Demand"   value={pct(waitlistPct)}  sub={`${totalWaitlist} on waitlists`} accent="#00A9CE"/>
      </div>

      {/* ── Program Snapshot bars ── */}
      {/* ── FT Staff Allocation — always visible ── */}
      {ftStaffBudget > 0 && (
        <div className="bg-white rounded-lg shadow-sm p-5">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div>
              <div className="text-xs font-bold uppercase" style={{letterSpacing:"0.12em",color:"#5C462B"}}>FT Staff Allocation vs. 60% Target</div>
              <div className="text-xs text-slate-700 mt-0.5">
                {ftStaffCount} FT staff × ${FT_ANNUAL_SALARY.toLocaleString()} = ${ftStaffBudget.toLocaleString()} total payroll &nbsp;·&nbsp; 60% target = ${Math.round(ftStaffCap60).toLocaleString()}
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              {antFtPct > 0.6 && <span className="text-xs font-semibold px-2 py-1 rounded-full bg-red-50 text-red-600">⚠ Budgeted over 60%</span>}
              {actFtPct > 0.6 && <span className="text-xs font-semibold px-2 py-1 rounded-full bg-red-50 text-red-600">⚠ Actuals over 60%</span>}
              {antFtPct <= 0.6 && actFtPct <= 0.6 && antFtStaff > 0 && <span className="text-xs font-semibold px-2 py-1 rounded-full bg-green-50 text-green-700">✓ Under 60%</span>}
            </div>
          </div>
          <div className="space-y-3">
            {/* Budgeted bar */}
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-700 font-medium">Budgeted FT Staff Cost</span>
                <span className="font-mono font-semibold" style={{color: antFtPct > 0.6 ? "#E35205" : antFtPct > 0.5 ? "#F6AB00" : "#84BD00"}}>
                  {dollar(Math.round(antFtStaff))} &nbsp;—&nbsp; {(antFtPct*100).toFixed(1)}% of payroll
                </span>
              </div>
              <div className="relative h-3 rounded-full bg-gray-200 overflow-hidden">
                <div className="h-full rounded-full transition-all" style={{
                  width: Math.min(antFtPct/0.6*100, 100)+"%",
                  background: antFtPct > 0.6 ? "#E35205" : antFtPct > 0.5 ? "#F6AB00" : "#29ABE2"
                }}/>
                {/* 60% target tick */}
                <div className="absolute top-0 bottom-0 w-px bg-slate-400" style={{left:"100%"}}/>
              </div>
            </div>
            {/* Actuals bar */}
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-700 font-medium">Actual FT Staff Cost</span>
                <span className="font-mono font-semibold" style={{color: actFtPct > 0.6 ? "#E35205" : actFtPct > 0.5 ? "#F6AB00" : "#84BD00"}}>
                  {dollar(Math.round(actFtStaff))} &nbsp;—&nbsp; {(actFtPct*100).toFixed(1)}% of payroll
                </span>
              </div>
              <div className="relative h-3 rounded-full bg-gray-200 overflow-hidden">
                <div className="h-full rounded-full transition-all" style={{
                  width: Math.min(actFtPct/0.6*100, 100)+"%",
                  background: actFtPct > 0.6 ? "#E35205" : actFtPct > 0.5 ? "#F6AB00" : "#84BD00"
                }}/>
              </div>
            </div>
            <div className="text-xs text-slate-700">Bar fills to 100% at the 60% target. Spills red if over.</div>
          </div>
        </div>
      )}

      <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
        <SectionHeader id="snapshot" title="Program Snapshot: Budgeted vs Actual" sub="Portfolio totals — revenue, enrollment, and cost vs. plan" collapsed={collapsed} onToggle={toggleSection}/>
        {!collapsed["snapshot"]&&<div className="p-5 space-y-5">
          <PBar label="Total Revenue"      actual={actRev}  budget={antRev}  ff={v=>dollar(v)}/>
          <PBar label="Total Enrollment"   actual={actEnr}  budget={antEnr}  ff={v=>v.toString()}/>
          <PBar label="Total Program Cost" actual={actCost} budget={antCost} ff={v=>dollar(v)} inv/>

        </div>
        }
      </div>

      {/* ── Programs by Area ── */}
      {areaRollup.length>0&&(
        <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
          <SectionHeader id="areabreakdown" title="Programs by Area" sub="Inventory distribution, avg fill rate, and net P/L by area" collapsed={collapsed} onToggle={toggleSection}/>
          {!collapsed["areabreakdown"]&&<div className="p-4 space-y-2.5">
            {[...areaRollup].sort((a,b)=>b.count-a.count).map(r=>{
              const barW = Math.round((r.count/kpis.length)*100);
              const barColor = r.avgFill>=0.7?"#84BD00":r.avgFill>=0.6?"#F6AB00":"#E35205";
              const healthyN  = kpis.filter(p=>p.area===r.area&&p.status==="Healthy").length;
              const redesignN = kpis.filter(p=>p.area===r.area&&p.status==="Needs Redesign").length;
              return (
                <div key={r.area}>
                  <div className="flex items-center justify-between mb-1 gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-slate-800 truncate">{r.area}</span>
                      <span className="text-xs text-slate-700 shrink-0">{r.count} program{r.count!==1?"s":""}</span>
                      {healthyN>0&&<span className="text-xs font-semibold text-green-600 shrink-0">{healthyN} healthy</span>}
                      {redesignN>0&&<span className="text-xs font-semibold text-red-500 shrink-0">{redesignN} needs redesign</span>}
                    </div>
                    <span className={`text-xs font-mono font-semibold shrink-0 ${r.profit>=0?"text-green-700":"text-red-600"}`}>{dollar(r.profit)}</span>
                  </div>
                  <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{width:`${barW}%`,backgroundColor:barColor}}/>
                  </div>
                </div>
              );
            })}
            <p className="text-xs text-slate-700 pt-1">Bar width = share of total programs · Bar color = avg fill rate (green ≥70%, yellow 60–69%, red &lt;60%)</p>
          </div>
          }
        </div>
      )}

      {/* ── Top/Bottom Performers ── */}
      {kpis.length>=3&&(
        <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
          <SectionHeader id="topbottom" title="Top & Bottom Performers" sub="Fill rate and cost recovery leaders and laggards" collapsed={collapsed} onToggle={toggleSection}/>
          {!collapsed["topbottom"]&&<div className="p-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[
            {title:"Top 3 — Fill Rate",           data:top3Fill, metric:p=>pct(p.fillRate),    good:true},
            {title:"Bottom 3 — Fill Rate",         data:bot3Fill, metric:p=>pct(p.fillRate),    good:false},
            {title:"Top 3 — Cost Recovery",        data:top3CR,   metric:p=>pct(p.costRecovery),good:true},
            {title:"Bottom 3 — Cost Recovery",     data:bot3CR,   metric:p=>pct(p.costRecovery),good:false},
          ].map(({title,data,metric,good})=>(
            <div key={title} className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
              <div className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white" style={{backgroundColor:good?"#4A6B00":"#E35205"}}>{title}</div>
              {data.map((p,i)=>(
                <div key={p.id} className={`px-4 py-2.5 flex items-center justify-between ${i>0?"border-t border-slate-50":""}`}>
                  <div>
                    <button onClick={()=>onEdit(p)} className="text-sm font-semibold text-slate-800 hover:text-blue-600 hover:underline text-left">{p.name}</button>
                    <div className="text-xs text-slate-700">{p.area} — {p.season} FY {toFY(p.year)}</div>
                  </div>
                  <div className={`text-sm font-bold ${good?"text-green-700":"text-red-600"}`}>{metric(p)}</div>
                </div>
              ))}
            </div>
          ))}
          </div>
          }
        </div>
      )}

      {/* ── High Demand Programs (Waitlist) ── */}
      {highDemand.length>0&&(
        <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
          <div className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white" style={{backgroundColor:"#00A9CE",color:"#5C462B"}}>
            High Demand — Programs with Waitlists
          </div>
          {highDemand.map((p,i)=>(
            <div key={p.id} className={`px-4 py-2.5 flex items-center justify-between gap-4 ${i>0?"border-t border-slate-50":""} hover:bg-gray-200`}>
              <div className="flex-1 min-w-0">
                <button onClick={()=>onEdit(p)} className="text-sm font-semibold text-slate-800 hover:text-blue-600 hover:underline text-left">{p.name}</button>
                <div className="text-xs text-slate-700">{p.area} — {p.season} FY {toFY(p.year)} — {p.staff_name}</div>
              </div>
              <div className="flex gap-4 text-xs font-mono text-slate-700 shrink-0">
                <span>Fill: {pct(p.fillRate)}</span>
                <span className="font-bold ">{p.waitlist} on waitlist</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Revenue per Participant by Area ── */}
      {rppByArea.filter(r=>r.enr>0).length>1&&(
        <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
          <SectionHeader id="rpp" title="Revenue per Participant by Area" sub={`Overall avg: ${totalActEnr>0?dollar(revPerPart):"—"}`} collapsed={collapsed} onToggle={toggleSection}/>
          {!collapsed["rpp"]&&<div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                <th className="px-4 py-2 text-left font-semibold">Area</th>
                <th className="px-4 py-2 text-left font-semibold">Participants</th>
                <th className="px-4 py-2 text-left font-semibold">Revenue</th>
                <th className="px-4 py-2 text-left font-semibold">Rev / Participant</th>
              </tr></thead>
              <tbody>{rppByArea.filter(r=>r.enr>0).map((r,i)=>(
                <tr key={r.area} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/50"}`}>
                  <td className="px-4 py-2.5 font-semibold text-slate-800">{r.area}</td>
                  <td className="px-4 py-2.5 text-slate-700">{r.enr}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{dollar(r.rev)}</td>
                  <td className="px-4 py-2.5 font-mono text-xs font-bold">{dollar(r.rpp)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          </div>
          }
        </div>
      )}

      {/* ── NPS Summary ── */}
      {withNPS.length>0&&(
        <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
          <SectionHeader id="nps" title="NPS Summary" sub={`${withNPS.length} of ${kpis.length} programs have NPS data · Portfolio avg NPS: ${avgNPS??'—'}`} badge={avgNPS!=null?(avgNPS>=50?"Strong":avgNPS>=0?"Acceptable":"Needs Review"):null} collapsed={collapsed} onToggle={toggleSection}/>
          {!collapsed["nps"]&&<><div className="px-4 py-3 border-b border-slate-100 flex items-center justify-end">
            <div className="text-right">
              <div className="text-xs text-slate-700">Portfolio Avg NPS</div>
              <div className={`text-2xl font-black ${avgNPS>=50?"text-green-600":avgNPS>=0?"text-amber-500":"text-red-500"}`}>{avgNPS??"—"}</div>
            </div>
          </div>
          {npsByArea.length>1&&(
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                  <th className="px-4 py-2 text-left font-semibold">Area</th>
                  <th className="px-4 py-2 text-left font-semibold">Programs w/ NPS</th>
                  <th className="px-4 py-2 text-left font-semibold">Avg NPS</th>
                  <th className="px-4 py-2 text-left font-semibold">Rating</th>
                </tr></thead>
                <tbody>{npsByArea.map((r,i)=>(
                  <tr key={r.area} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/50"}`}>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{r.area}</td>
                    <td className="px-4 py-2.5 text-slate-700">{r.count}</td>
                    <td className={`px-4 py-2.5 font-bold text-lg ${r.avg>=70?"text-green-600":r.avg>=50?"text-amber-500":"text-red-500"}`}>{r.avg}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-700">{r.avg>=70?"Strong":r.avg>=50?"Acceptable":"Needs Review"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {withNPS.length>0&&(
            <div className="overflow-x-auto border-t border-slate-100">
              <table className="w-full text-xs">
                <thead><tr className="bg-slate-50 text-slate-700 uppercase tracking-wider">
                  <th className="px-4 py-2 text-left font-semibold">Program</th>
                  <th className="px-4 py-2 text-center font-semibold text-green-600">Promoters</th>
                  <th className="px-4 py-2 text-center font-semibold text-amber-500">Passives</th>
                  <th className="px-4 py-2 text-center font-semibold text-red-500">Detractors</th>
                  <th className="px-4 py-2 text-center font-semibold">Total</th>
                  <th className="px-4 py-2 text-center font-semibold">NPS</th>
                </tr></thead>
                <tbody>{withNPS.sort((a,b)=>b.nps-a.nps).map((p,i)=>{
                  const npsColor=p.nps>=50?"#84BD00":p.nps>=0?"#F6AB00":"#E35205";
                  return(
                    <tr key={p.id} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"}`}>
                      <td className="px-4 py-2.5">
                        <button onClick={()=>onEdit(p)} className="font-semibold text-slate-800 hover:text-blue-600 hover:underline text-left">{p.name}</button>
                        <div className="text-slate-700">{p.area} · {p.season}</div>
                      </td>
                      <td className="px-4 py-2.5 text-center font-bold text-green-600">{p.nps_promoters||"—"}</td>
                      <td className="px-4 py-2.5 text-center font-bold text-amber-500">{p.nps_passives||"—"}</td>
                      <td className="px-4 py-2.5 text-center font-bold text-red-500">{p.nps_detractors||"—"}</td>
                      <td className="px-4 py-2.5 text-center text-slate-700">{p.nps_total||"—"}</td>
                      <td className="px-4 py-2.5 text-center font-black" style={{color:npsColor}}>{p.nps}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
        </>}
        </div>
      )}

      {/* ── Capacity Utilization by Area ── */}
      {areaRollup.length>1&&(
        <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
          <SectionHeader id="capacity" title="Capacity Utilization by Area" sub="Avg fill rate per area — green ≥70%, yellow 60–69%, red <60%" collapsed={collapsed} onToggle={toggleSection}/>
          {!collapsed["capacity"]&&<div className="p-4 space-y-3">
            {[...areaRollup].sort((a,b)=>b.avgFill-a.avgFill).map(r=>{
              const fillColor = r.avgFill>=0.7?"#84BD00":r.avgFill>=0.6?"#F6AB00":"#E35205";
              return(
                <div key={r.area}>
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-800">{r.area}</span>
                      <span className="text-xs text-slate-700">{r.count} program{r.count!==1?"s":""}</span>
                      {r.waitlist>0&&<span className="text-xs font-semibold ">{r.waitlist} waitlisted</span>}
                    </div>
                    <div className="flex items-center gap-3 text-xs font-mono">
                      <span className="font-bold" style={{color:fillColor}}>{pct(r.avgFill)} fill</span>
                      <span className="text-slate-700">{pct(r.avgCR)} CR</span>
                      <span className={r.profit>=0?"text-green-700 font-semibold":"text-red-600 font-semibold"}>{dollar(r.profit)}</span>
                    </div>
                  </div>
                  <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all" style={{width:`${Math.min(r.avgFill*100,100)}%`,backgroundColor:fillColor}}/>
                  </div>
                </div>
              );
            })}
          </div>
          }
        </div>
      )}

      {/* ── Classification Mix ── */}
      {classMix.length>0&&(
        <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
          <SectionHeader id="classmix" title="Program Mix by Classification" sub="Balance of community service vs. revenue-generating programs" collapsed={collapsed} onToggle={toggleSection}/>
          {!collapsed["classmix"]&&<div className="p-4">
            <div className="flex h-4 rounded-full overflow-hidden mb-4 gap-0.5">
              {classMix.map(c=>(
                <div key={c.label} title={`${c.label}: ${c.count} programs`}
                  style={{width:`${(c.count/kpis.length)*100}%`,backgroundColor:classMixColors[c.label]||"#94a3b8"}}/>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {classMix.map(c=>(
                <div key={c.label} className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50">
                  <div className="w-2.5 h-2.5 rounded-full mt-1 shrink-0" style={{backgroundColor:classMixColors[c.label]||"#94a3b8"}}/>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-bold text-slate-800">{c.label}</div>
                    <div className="text-xs text-slate-700">{c.count} program{c.count!==1?"s":""} · {Math.round((c.count/kpis.length)*100)}% of inventory</div>
                    <div className="text-xs font-mono text-slate-700 mt-0.5">{dollar(c.revenue)} revenue · <span className={c.profit>=0?"text-green-600":"text-red-500"}>{dollar(c.profit)} net</span></div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          }
        </div>
      )}


      {/* ── Staff Workload Allocation ── */}
      {workloadByStaff.length>0&&(
        <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
          <SectionHeader id="workload" title="Staff Workload Allocation"
            sub="Total FT time across all programs — 100% = one full-time salary"
            badge={workloadByStaff.some(s=>s.totalWL>60)?"⚠ Over-allocation flagged":null} collapsed={collapsed} onToggle={toggleSection}/>
          {!collapsed["workload"]&&<div className="p-4 space-y-3">
            {workloadByStaff.map(s=>{
              const over = s.totalWL>75;
              const warn = s.totalWL>60&&!over;
              const color = over?"#E35205":warn?"#F6AB00":"#00A9CE";
              const bg    = over?"#FDF0E6":warn?"#FEF4DC":"#F5E6EF";
              const barW  = Math.min((s.totalWL/60)*50,100); // 60% maps to midpoint (50% of bar width)
              const flagged = s.programs?.filter(p=>p.wlPct>0)||[];
              return(
                <div key={s.name}>
                  <div className="flex items-center justify-between mb-1 gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-slate-800 truncate">{s.name}</span>
                      <span className="text-xs text-slate-700">{s.count} program{s.count!==1?"s":""}</span>
                      {over&&<span className="text-xs font-bold px-1.5 py-0.5 rounded shrink-0" style={{background:"#FAE8D8",color:"#E35205"}}>Over-allocated</span>}
                      {warn&&<span className="text-xs font-bold px-1.5 py-0.5 rounded shrink-0" style={{background:"#FEF4DC",color:"#F6AB00"}}>Review needed</span>}
                    </div>
                    <span className="text-sm font-bold shrink-0" style={{color}}>{s.totalWL.toFixed(1)}%</span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden mb-1" style={{background:"#f1f5f9",position:"relative"}}>
                    {/* 60% marker line */}
                    <div className="absolute top-0 bottom-0 w-px bg-slate-400 opacity-50 z-10" style={{left:"50%"}}/>
                    <div className="h-full rounded-full transition-all" style={{width:`${barW}%`,background:color}}/>
                  </div>
                  {(over||warn)&&flagged.length>0&&(
                    <div className="mt-1.5 text-xs text-slate-700 flex flex-wrap gap-x-3 gap-y-0.5">
                      {flagged.map((pr,i)=>(
                        <span key={i}>{pr.name} <span className="font-mono font-semibold" style={{color}}>{pr.wlPct.toFixed(1)}%</span></span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          }
          <div className="px-4 py-3 border-t border-slate-100 bg-slate-50 text-xs text-slate-700">
            Bar midpoint = 60% (recommended program allocation ceiling). Amber = 60–75%, Red = over 75%. The remaining ~40% covers meetings, marketing, planning, and strategic work.
          </div>
        </div>
      )}

      {/* ── Program Detail ── */}
      <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 flex-wrap gap-2">
          <div>
            <h2 className="font-bold text-slate-800 text-sm">Program Detail</h2>
            {dv==="summary"&&<p className="text-xs text-slate-700 mt-0.5">Year-over-year in <span className="font-semibold text-slate-700">vs Prior</span> column · Full trend history in <span className="font-semibold ">Multi-Season</span> tab</p>}
          </div>
          <div className="flex gap-1">
            {[["summary","Summary"],["variances","Variances"],["progress","Progress"]].map(([v,l])=>(
              <button key={v} onClick={()=>setDv(v)}
                className={`text-xs px-3 py-1.5 rounded font-medium transition ${dv===v?"text-white":"bg-gray-200 text-slate-700 hover:bg-slate-200"}`}
                style={dv===v?{backgroundColor:"#00A9CE"}:{}}>{l}</button>
            ))}
          </div>
        </div>
        {vis.length===0 ? (
          <div className="p-8 text-center text-slate-700 text-sm">No programs found. <button onClick={onAddProgram} className=" font-semibold underline">Add a program.</button></div>
        ) : dv==="summary" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                {[["name","Program"],["staff_name","Staff"],["area","Area"],["season","Season"],["fillRate","Fill Rate"],["costRecovery","Cost Recovery"],["profitLoss","Net P/(L)"],["totalCost","Total Cost"],["waitlist","Waitlist"],["trend","Trend"],["nps","NPS"],["status","Status"],[null,"Classes"],[null,"vs Prior"],[null,""]].map(([col,h])=>(
                  <th key={h} className={col?`px-3 py-2 text-left font-semibold cursor-pointer hover:text-slate-800 select-none ${sort.col===col?"text-slate-800":""}`:"px-3 py-2 text-left font-semibold"}
                    onClick={col?()=>toggleSort(col):undefined}>
                    {h}{col&&<span className="ml-1 text-slate-400">{sortIcon(col)}</span>}
                  </th>
                ))}
              </tr></thead>
              <tbody>{sortedKpis.map((p,i)=>{
                const prior = priorMap[p.id];
                return (
                <tr key={p.id} className={`border-t border-slate-50 hover:bg-gray-200 ${i%2===0?"bg-white":"bg-slate-50/50"}`}>
                  <td className="px-3 py-2.5 font-semibold text-slate-800">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button onClick={()=>onEdit(p)} className="hover:text-blue-600 hover:underline text-left">{p.name}</button>
                      {p.notes&&<span title={p.notes} className="text-slate-400 hover:text-slate-700 cursor-help text-xs">●</span>}
                      {(()=>{
                        const svt=getSvcTarget(p.service_category,p.costRecovery);
                        if(!svt||!p.hasActuals||p.costRecovery>=svt.min) return null;
                        // If manager has set a pricing decision, show subsidy badge instead
                        if(p.pricing_decision==="Intentional full subsidy"||p.pricing_rationale){
                          return <span className="text-xs font-semibold px-1.5 py-0.5 rounded" style={{background:"#F5E6EF",color:"#3730a3"}}>Subsidized</span>;
                        }
                        const enrollment=p.act_enrollment||0;
                        const targetRev=p.totalCost*svt.min;
                        const currentFee=p.fee>0?p.fee:(enrollment>0?p.revenue/enrollment:null);
                        const sugFee=enrollment>0?targetRev/enrollment:null;
                        const gap=sugFee!=null&&currentFee!=null?sugFee-currentFee:null;
                        if(!gap||gap<=0) return null;
                        return <span className="text-xs font-semibold px-1.5 py-0.5 rounded" style={{background:"#FAE8D8",color:"#E35205"}}>+{dollar(Math.ceil(gap))}/person needed</span>;
                      })()}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-slate-700 text-xs">{p.staff_name}</td>
                  <td className="px-3 py-2.5 text-slate-700">{p.area}</td>
                  <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{p.season} FY {toFY(p.year)}</td>
                  <td className="px-3 py-2.5 font-mono">{pct(p.fillRate)}</td>
                  <td className="px-3 py-2.5 font-mono">{pct(p.costRecovery)}</td>
                  <td className={`px-3 py-2.5 font-mono font-semibold ${p.profitLoss>=0?"text-green-700":"text-red-600"}`}>{dollar(p.profitLoss)}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-700">{dollar(p.totalCost)}</td>
                  <td className="px-3 py-2.5 text-slate-700">{p.waitlist||0}</td>
                  <td className="px-3 py-2.5 text-slate-700">{p.trend}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">
                    {p.nps>0?<span className="font-bold" style={{color:p.nps>=50?"#84BD00":p.nps>=0?"#F6AB00":"#E35205"}}>{p.nps}</span>:<span className="text-slate-400">—</span>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <Badge status={p.status}/>
                    {p.is_umbrella&&<span className="ml-1 text-xs font-semibold" style={{color:"#007A99"}}>☂</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    {p.is_umbrella&&Array.isArray(p.sub_programs)&&p.sub_programs.length>0&&(()=>{
                      const sessions=p.sub_programs.filter(s=>s.label);
                      const struggling=sessions.filter(s=>s.capacity>0&&Math.round((s.enrollment/s.capacity)*100)<60);
                      const waitlisted=sessions.filter(s=>parseInt(s.waitlist)>0);
                      const stale=sessions.filter(s=>s.updatedAt&&((Date.now()-new Date(s.updatedAt).getTime())>90*24*60*60*1000));
                      return(
                        <div className="flex flex-wrap gap-1">
                          <span className="text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap" style={{background:"rgba(0,169,206,0.1)",color:"#007A99"}}>
                            {sessions.length} class{sessions.length!==1?"es":""}
                          </span>
                          {struggling.length>0&&<span className="text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap" style={{background:"#FDF0E6",color:"#E35205"}}>⚠ {struggling.length} &lt;60%</span>}
                          {waitlisted.length>0&&<span className="text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap" style={{background:"#FEF4DC",color:"#8A5E00"}}>⚡ {waitlisted.reduce((a,s)=>a+(parseInt(s.waitlist)||0),0)} wait</span>}
                          {stale.length>0&&<span className="text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap" style={{background:"#f1f5f9",color:"#64748b"}}>🕐 stale</span>}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {prior ? (
                      <div className="text-xs space-y-0.5">
                        <div className={`font-mono font-semibold ${prior.fillDelta>=0?"text-green-600":"text-red-500"}`}>
                          Fill: {prior.fillDelta>=0?"+":""}{(prior.fillDelta*100).toFixed(1)}pp
                        </div>
                        <div className={`font-mono font-semibold ${prior.crDelta>=0?"text-green-600":"text-red-500"}`}>
                          CR: {prior.crDelta>=0?"+":""}{(prior.crDelta*100).toFixed(1)}pp
                        </div>
                        <div className="text-slate-400">vs {prior.label}</div>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5"><button onClick={()=>onEdit(p)} className="text-xs text-slate-700 hover:text-slate-800 font-medium">Edit</button></td>
                </tr>
                );
              })}</tbody>
            </table>
          </div>
        ) : dv==="variances" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                  <th className="px-3 py-2 text-left font-semibold">Program</th>
                  <th className="px-3 py-2 text-center font-semibold" colSpan={3}>Enrollment</th>
                  <th className="px-3 py-2 text-center font-semibold border-l border-slate-200" colSpan={3}>Revenue</th>
                  <th className="px-3 py-2 text-center font-semibold border-l border-slate-200" colSpan={3}>Total Cost</th>
                  <th className="px-3 py-2 text-center font-semibold border-l border-slate-200" colSpan={3}>Cost Recovery</th>
                  <th className="px-3 py-2 text-center font-semibold border-l border-slate-200" colSpan={3}>Net Profit/(Loss)</th>
                </tr>
                <tr className="bg-slate-50 text-xs text-slate-400 uppercase">
                  <th className="px-3 py-1"/>
                  <th className="px-2 py-1 text-center">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                  <th className="px-2 py-1 text-center border-l border-slate-200">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                  <th className="px-2 py-1 text-center border-l border-slate-200">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                  <th className="px-2 py-1 text-center border-l border-slate-200">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                  <th className="px-2 py-1 text-center border-l border-slate-200">Bud.</th><th className="px-2 py-1 text-center">Actual</th><th className="px-2 py-1 text-center">Var.</th>
                </tr>
              </thead>
              <tbody>{sortedKpis.map((p,i)=>(
                <tr key={p.id} className={`border-t border-slate-50 hover:bg-gray-200 ${i%2===0?"bg-white":"bg-slate-50/50"}`}>
                  <td className="px-3 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                    <button onClick={()=>onEdit(p)} className="hover:text-blue-600 hover:underline text-left">{p.name}</button>
                    {!p.hasActuals&&!p.is_archived&&(
                      <span className="ml-2 text-xs px-1.5 py-0.5 rounded font-semibold" style={{background:"#FEF4DC",color:"#8A5E00"}}>Budgeted Only</span>
                    )}

                    {(()=>{
                      const svt=getSvcTarget(p.service_category,p.costRecovery);
                      if(!svt||!p.hasActuals||p.costRecovery>=svt.min) return null;
                      const enrollment=p.act_enrollment||0;
                      const targetRev=p.totalCost*svt.min;
                      const currentFee=p.fee>0?p.fee:(enrollment>0?p.revenue/enrollment:null);
                      const sugFee=enrollment>0?targetRev/enrollment:null;
                      const gap=sugFee!=null&&currentFee!=null?sugFee-currentFee:null;
                      if(!gap||gap<=0) return null;
                      return <span className="ml-2 text-xs font-semibold px-1.5 py-0.5 rounded" style={{background:"#FAE8D8",color:"#E35205"}}>+{dollar(Math.ceil(gap))}/person needed</span>;
                    })()}
                  </td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs">{p.ant_enrollment}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{p.act_enrollment}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varEnr)}`}>{vNum(p.varEnr)}</td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs border-l border-slate-100">{dollar(p.antRevenue)}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{dollar(p.revenue)}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varRev)}`}>{vDollar(p.varRev)}</td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs border-l border-slate-100">{dollar(p.antTotal)}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{dollar(p.totalCost)}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varCost,true)}`}>{vDollar(p.varCost)}</td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs border-l border-slate-100">{pct(p.antCR)}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{pct(p.costRecovery)}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varCR)}`}>{vPct(p.varCR)}</td>
                  <td className="px-2 py-2.5 text-center text-slate-700 font-mono text-xs border-l border-slate-100">{dollar(p.antProfit)}</td>
                  <td className="px-2 py-2.5 text-center font-mono text-xs">{dollar(p.profitLoss)}</td>
                  <td className={`px-2 py-2.5 text-center font-mono text-xs ${vc(p.varProfit)}`}>{vDollar(p.varProfit)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : (
          <div className="p-4 space-y-5">{sortedKpis.map(p=>(
            <div key={p.id} className="border border-slate-100 rounded-lg p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <button onClick={()=>onEdit(p)} className="font-semibold text-slate-800 hover:text-blue-600 hover:underline text-left">{p.name}</button>
                  <div className="text-xs text-slate-700">{p.area} - {p.season} FY {toFY(p.year)}{p.staff_name?" - "+p.staff_name:""}</div>
                </div>
                <Badge status={p.status}/>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <PBar label="Enrollment"  actual={p.act_enrollment} budget={p.ant_enrollment} ff={v=>v.toString()}/>
                <PBar label="Revenue"     actual={p.revenue}        budget={p.antRevenue}      ff={v=>dollar(v)}/>
                <PBar label="Total Cost"  actual={p.totalCost}      budget={p.antTotal}        ff={v=>dollar(v)} inv/>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <PBar label="Cost Recovery"     actual={p.costRecovery*100} budget={p.antCR*100}  ff={v=>`${v.toFixed(1)}%`}/>
                <PBar label="Net Profit/(Loss)" actual={p.profitLoss}       budget={p.antProfit}  ff={v=>dollar(v)}/>
              </div>
            </div>
          ))}</div>
        )}
      </div>

      {/* ── Status Guide ── */}
      <div className="bg-white rounded-lg shadow-sm p-4">
        <h3 className="font-bold text-slate-800 text-sm mb-3">Status Guide</h3>
        <div className="space-y-2 text-sm">
          <div className="flex items-center gap-3"><Badge status="Healthy"/><span className="text-slate-700">70%+ fill rate and 100%+ cost recovery</span></div>
          <div className="flex items-center gap-3"><Badge status="Monitor"/><span className="text-slate-700">60-69.9% fill rate or approaching targets</span></div>
          <div className="flex items-center gap-3"><Badge status="Needs Redesign"/><span className="text-slate-700">Below 60% fill rate or below 50% cost recovery</span></div>
        </div>
      </div>
      {/* Capital Improvement Fund Panel */}
      {kpis.some(p=>p.hasActuals)&&(()=>{
        const capYears=["all",...[...new Set(kpis.filter(p=>p.hasActuals).map(p=>toFY(p.year)))].sort().reverse()];
        // Only programs with both revenue and a cost count: a program with revenue
        // entered and no costs would otherwise show its whole revenue as "surplus".
        const withCost=kpis.filter(p=>p.hasActuals&&p.totalCost>0&&p.revenue>0);
        const capKpis=capitalYear==="all"?withCost:withCost.filter(p=>toFY(p.year)===capitalYear);
        const skipped=(capitalYear==="all"?kpis.filter(p=>p.hasActuals):kpis.filter(p=>p.hasActuals&&toFY(p.year)===capitalYear)).length-capKpis.length;
        const surplusProgs=[...capKpis].filter(p=>p.profitLoss>0).sort((a,b)=>b.profitLoss-a.profitLoss);
        const deficitProgs=capKpis.filter(p=>p.profitLoss<0);
        const netPL=capKpis.reduce((a,p)=>a+p.profitLoss,0);
        const suggested=Math.max(0,Math.round(netPL*(capitalPct/100)));
        const maxBar=surplusProgs.length>0?surplusProgs[0].profitLoss:1;
        // The other way to fund renewal: the infrastructure reinvestment charge in Formula Config (facility hours × $/hr)
        const capCharge=capKpis.reduce((a,p)=>a+(calcCR(p,"act_").capital||0),0);
        const capRateYears=[...new Set(capKpis.map(p=>getFyConfig(p.year).capitalRate).filter(r=>r>0))];
        return(
          <div className="bg-white p-5" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.09)"}}>
            <div className="flex items-start justify-between flex-wrap gap-3 mb-4">
              <div>
                <div className="text-xs font-bold uppercase" style={{letterSpacing:"0.12em",color:"#5C462B"}}>Capital Improvement Fund</div>
                <div className="text-xs mt-0.5" style={{color:"#A09080"}}>What a share of net program surplus (revenue less full cost) would set aside for building renewal.  Programs with revenue but no cost entered are left out{skipped>0?` (${skipped} skipped)`:""}.</div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs" style={{color:"#A09080"}}>Rate:</span>
                {[3,5,10,15].map(pct=>(
                  <button key={pct} onClick={()=>setCapitalPct(pct)}
                    className="text-xs font-bold px-2 py-1 rounded border transition"
                    style={capitalPct===pct?{background:"#5C462B",color:"#fff",borderColor:"#5C462B"}:{background:"#fff",color:"#A09080",borderColor:"rgba(92,70,43,0.2)"}}>
                    {pct}%
                  </button>
                ))}
                <div className="flex items-center gap-1">
                  <input type="number" value={capitalPct}
                    onChange={e=>setCapitalPct(Math.max(0,Math.min(100,parseFloat(e.target.value)||0)))}
                    className="w-14 text-xs text-center rounded border border-slate-200 px-2 py-1"
                    style={{MozAppearance:"textfield"}}/>
                  <span className="text-xs" style={{color:"#A09080"}}>%</span>
                </div>
                <select value={capitalYear} onChange={e=>setCapitalYear(e.target.value)}
                  className="text-xs rounded border border-slate-200 px-2 py-1 bg-white" style={{color:"#5C462B"}}>
                  {capYears.map(y=><option key={y} value={y}>{y==="all"?"All Years":"FY "+y}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 mb-4">
              {[
                {label:"Portfolio Net P/(L)",value:dollar(Math.round(netPL)),color:netPL>=0?"#84BD00":"#E35205"},
                {label:"Surplus Programs",value:surplusProgs.length+" programs",color:"#84BD00"},
                {label:"Subsidy Programs",value:deficitProgs.length+" programs",color:"#E35205"},
                {label:"Suggested Allocation",value:netPL>0?dollar(suggested):"--",color:"#00A9CE"},
              ].map(({label,value,color})=>(
                <div key={label} className="rounded p-3" style={{background:"rgba(0,0,0,0.025)",border:"1px solid rgba(0,0,0,0.06)"}}>
                  <div className="text-xs uppercase font-bold mb-1" style={{letterSpacing:"0.08em",color:"#A09080",fontSize:"10px"}}>{label}</div>
                  <div className="text-lg font-bold" style={{color}}>{value}</div>
                </div>
              ))}
            </div>
            {netPL>0?(
              <div className="space-y-3">
                {surplusProgs.slice(0,5).map(p=>(
                  <div key={p.id} className="flex items-center gap-3">
                    <div className="flex-1 text-xs truncate" style={{color:"#5C462B"}}>{p.name}</div>
                    <div className="w-28 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full rounded-full" style={{width:Math.min(100,Math.round(p.profitLoss/maxBar*100))+"%",background:"#84BD00"}}/>
                    </div>
                    <div className="text-xs font-mono font-semibold w-20 text-right" style={{color:"#84BD00"}}>{dollar(Math.round(p.profitLoss))}</div>
                    <div className="text-xs font-mono w-16 text-right" style={{color:"#A09080"}}>{dollar(Math.round(p.profitLoss*(capitalPct/100)))}</div>
                  </div>
                ))}
                <div className="rounded px-3 py-2.5 text-xs space-y-1" style={{background:"rgba(0,169,206,0.05)",border:"1px solid rgba(0,169,206,0.15)",color:"#5C462B"}}>
                  <div>Setting aside <b>{capitalPct}%</b> of the {dollar(Math.round(netPL))} net surplus gives <span className="font-bold" style={{color:"#00A9CE"}}>{dollar(suggested)}</span> for capital.  The rate is a district choice; nothing here is written to the budget.</div>
                  {capRateYears.length>0
                    ?<div>Compare: the infrastructure reinvestment charge in Formula Config (${capRateYears.join("/")} per facility hour) would build <b>{dollar(Math.round(capCharge))}</b> into program costs for these programs instead.</div>
                    :<div>The other route is the infrastructure reinvestment charge in Formula Config: a set aside per facility hour built into each program's cost and fee rather than taken from surplus after the fact.  It is off (0) today.</div>}
                </div>
              </div>
            ):(
              <div className="rounded px-3 py-2.5 text-xs" style={{background:"#FDF0E6",border:"1px solid rgba(227,82,5,0.2)",color:"#A33900"}}>
                These programs run at a net deficit after full cost, so there is no surplus to set aside.  The infrastructure reinvestment charge in Formula Config is the route that still works when results are below cost.
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

// ─── Dashboard router ─────────────────────────────────────────────────────────
function Dashboard({programs,staffName,isManager,onEdit,onAddProgram}) {
  if(isManager) return <ManagerDashboard programs={programs} staffName={staffName} onEdit={onEdit} onAddProgram={onAddProgram}/>;
  return <StaffDashboard programs={programs} staffName={staffName} onEdit={onEdit} onAddProgram={onAddProgram}/>;
}

// ─── Multi-Season View ────────────────────────────────────────────────────────

function MultiSeasonView({programs,onEdit,staffName,isManager}) {
  const [search,setSearch]           = useState("");
  const [filterStaff,setFilterStaff] = useState(new Set());
  const [filterArea,setFilterArea]   = useState(new Set());
  const [filterYear,setFilterYear]   = useState(new Set());
  const [showSingle,setShowSingle]   = useState(false);
  const [msvOpen,setMsvOpen]         = useState(null);
  const [filterSeason,setFilterSeason] = useState(new Set());

  useEffect(()=>{
    if(!msvOpen) return;
    function handleClick(e){
      if(!e.target.closest("[data-msv-filter]")) setMsvOpen(null);
    }
    document.addEventListener("mousedown", handleClick);
    return ()=>document.removeEventListener("mousedown", handleClick);
  },[msvOpen]);
  const [expandedGroups,setExpandedGroups] = useState(new Set());
  const [expandedAreas,setExpandedAreas]   = useState(new Set());

  function toggleGroup(key){ setExpandedGroups(p=>{const n=new Set(p);n.has(key)?n.delete(key):n.add(key);return n;}); }
  function toggleArea(area){ setExpandedAreas(p=>{const n=new Set(p);n.has(area)?n.delete(area):n.add(area);return n;}); }

  function toggleMSV(setter,val){
    setter(prev=>{ const n=new Set(prev); n.has(val)?n.delete(val):n.add(val); return n; });
  }

  const allStaffMSV  = [...new Set(programs.filter(p=>!p.is_archived&&p.staff_name).map(p=>p.staff_name))].sort();
  const allAreasMSV  = [...new Set(programs.filter(p=>!p.is_archived&&p.area).map(p=>p.area))].sort();
  const allYearsMSV   = [...new Set(programs.filter(p=>!p.is_archived&&p.year).map(p=>toFY(p.year)))].sort().reverse();
  const allSeasonsMSV = [...new Set(programs.filter(p=>!p.is_archived&&p.season).map(p=>p.season))].sort();
  const filteredProgs = programs.filter(p=>
    (filterStaff.size===0  || filterStaff.has(p.staff_name)) &&
    (filterArea.size===0   || filterArea.has(p.area)) &&
    (filterYear.size===0   || filterYear.has(toFY(p.year))) &&
    (filterSeason.size===0 || filterSeason.has(p.season)) &&
    (!search || p.name.toLowerCase().includes(search.toLowerCase()))
  );

  const groups = useMemo(()=>{
    const map = {};
    filteredProgs.filter(p=>!p.is_archived).forEach(p=>{
      const key = `${(p.name||"").toLowerCase().trim()}__${(p.staff_name||"").toLowerCase().trim()}`;
      if(!map[key]) map[key]={name:p.name,area:p.area,staff:p.staff_name,seasons:[]};
      const k = calcKPIs(p);
      map[key].seasons.push({...p,...k});
    });
    return Object.values(map)
      .filter(g=>showSingle||g.seasons.length>1)
      .sort((a,b)=>{
        if(b.seasons.length!==a.seasons.length) return b.seasons.length-a.seasons.length;
        return a.name.localeCompare(b.name);
      });
  },[filteredProgs,showSingle]);

  return (
    <div className="space-y-4">
      {groups.length===0&&(
        <div className="rounded border border-slate-200 p-5 text-center space-y-2 bg-slate-50">
          <div className="text-2xl">📅</div>
          <div className="font-bold text-slate-800 text-sm">Multi-Season View</div>
          <div className="text-sm text-slate-700 max-w-sm mx-auto">{(filterStaff.size>0||filterArea.size>0||filterSeason.size>0||filterYear.size>0||search)?"No programs match the current filters — try clearing one or more filters.":"This view groups programs that run across multiple seasons. It becomes most useful once you have two or more seasons of data entered."}</div>
        </div>
      )}
      <div className="bg-white rounded-lg shadow-sm px-4 py-3 space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-bold text-slate-800 text-sm">Multi-Season View</h2>
            <p className="text-xs text-slate-700 mt-0.5">Programs offered in more than one season — matched by name and staff member. Sorted most seasons first.</p>
          </div>
          <button onClick={()=>setShowSingle(s=>!s)}
            className="text-xs px-3 py-1.5 rounded-lg border transition whitespace-nowrap shrink-0"
            style={showSingle?{background:"#00A9CE",color:"white",borderColor:"#00A9CE"}:{borderColor:"#e2e8f0",color:"#64748b"}}>
            {showSingle?"Showing all programs":"+ Include single-season"}
          </button>
        </div>
        <div className="bg-white rounded-lg shadow-sm px-4 py-3 flex flex-wrap gap-2 items-center relative">
          {[
            ...(isManager&&allStaffMSV.length>0?[{key:"staff",label:"Staff",opts:allStaffMSV,state:filterStaff,setter:setFilterStaff}]:[]),
            ...(allAreasMSV.length>0?[{key:"area",label:"Area",opts:allAreasMSV,state:filterArea,setter:setFilterArea}]:[]),
            ...(allSeasonsMSV.length>0?[{key:"season",label:"Season",opts:allSeasonsMSV,state:filterSeason,setter:setFilterSeason}]:[]),
            ...(allYearsMSV.length>0?[{key:"year",label:"Year",opts:allYearsMSV,state:filterYear,setter:setFilterYear}]:[]),
          ].map(({key,label,opts,state,setter})=>{
            const btnLabel = state.size===0 ? (key==="year"?"All Years":label) : state.size===1 ? (key==="year"?`FY ${[...state][0]}`:[...state][0]) : `${label} (${state.size})`;
            const isActive = state.size>0;
            return(
              <div key={key} className="relative" style={{zIndex:msvOpen===key?40:1}} data-msv-filter="true">
                <button onClick={()=>setMsvOpen(o=>o===key?null:key)}
                  className="flex items-center gap-1.5 text-sm rounded-lg border px-3 py-1.5 transition"
                  style={isActive?{background:"#00A9CE",color:"white",borderColor:"#00A9CE"}:{background:"white",color:"#64748b",borderColor:"#e2e8f0"}}>
                  <span>{btnLabel}</span>
                  <span style={{fontSize:"9px",opacity:.7}}>{msvOpen===key?"▲":"▼"}</span>
                </button>
                {msvOpen===key&&(
                  <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded shadow-sm min-w-48 py-1 max-h-64 overflow-y-auto"
                    style={{zIndex:50}}>
                    <button onClick={()=>setter(new Set())}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-left hover:bg-gray-100 transition border-b border-slate-100"
                      style={{color:state.size===0?"#00A9CE":"#374151"}}>
                      <span className="w-4 h-4 rounded border flex items-center justify-center shrink-0 text-xs"
                        style={state.size===0?{background:"#00A9CE",borderColor:"#00A9CE",color:"white"}:{borderColor:"#d1d5db"}}>
                        {state.size===0?"✓":""}
                      </span>
                      <span className={state.size===0?"font-semibold":""}>All {key==="year"?"Years":label}</span>
                    </button>
                    {opts.map(opt=>{
                      const sel=state.has(opt);
                      const disp=key==="year"?`FY ${opt}`:opt;
                      return(
                        <button key={opt} onClick={()=>toggleMSV(setter,opt)}
                          className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-left hover:bg-gray-100 transition"
                          style={{color:sel?"#00A9CE":"#374151"}}>
                          <span className="w-4 h-4 rounded border flex items-center justify-center shrink-0 text-xs"
                            style={sel?{background:"#00A9CE",borderColor:"#00A9CE",color:"white"}:{borderColor:"#d1d5db"}}>
                            {sel?"✓":""}
                          </span>
                          <span className={sel?"font-semibold":""}>{disp}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          <input className="flex-1 min-w-36 rounded border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2"
            autoComplete="off" placeholder="Search programs..." value={search} onChange={e=>setSearch(e.target.value)}/>
          {(filterStaff.size>0||filterArea.size>0||filterSeason.size>0||filterYear.size>0||search)&&(
            <button onClick={()=>{setFilterStaff(new Set());setFilterArea(new Set());setFilterSeason(new Set());setFilterYear(new Set());setSearch("");setMsvOpen(null);}}
              className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 transition">
              Clear
            </button>
          )}
        </div>
        {(filterStaff.size>0||filterArea.size>0||filterSeason.size>0||filterYear.size>0||search)&&(
          <div className="text-xs text-slate-500 px-1">
            {groups.length} program{groups.length!==1?"s":""} shown
          </div>
        )}
      </div>
      {groups.length===0&&(
        <div className="bg-white rounded-lg shadow-sm p-8 text-center text-slate-700 text-sm">
          {search
            ? "No matching programs."
            : showSingle
              ? "No active programs found."
              : "No programs with more than one season yet. Try toggling \"Show single-season\" to see all programs."}
        </div>
      )}
      {(()=>{
        // Group programs by area for parent accordions
        const byArea = {};
        groups.forEach(g=>{
          const area = g.area||"Other";
          if(!byArea[area]) byArea[area]=[];
          byArea[area].push(g);
        });
        const areaKeys = Object.keys(byArea).sort();
        return areaKeys.map(area=>{
          const areaGroups = byArea[area];
          const areaOpen   = expandedAreas.has(area);
          const totalSeasons = areaGroups.reduce((a,g)=>a+g.seasons.length,0);
          return(
            <div key={area} className="rounded overflow-hidden" style={{border:"1px solid rgba(92,70,43,0.2)"}}>
              {/* Area header */}
              <button onClick={()=>toggleArea(area)}
                className="w-full px-4 py-3 flex items-center justify-between text-left transition hover:bg-slate-50"
                style={{background:"#F5F2EF"}}>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-slate-800 text-sm">{area}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{background:"rgba(92,70,43,0.1)",color:"#5C462B"}}>
                    {areaGroups.length} program{areaGroups.length!==1?"s":""}
                  </span>
                  <span className="text-xs text-slate-500">{totalSeasons} season{totalSeasons!==1?"s":""} total</span>
                </div>
                <span className="text-slate-500 text-xs font-bold" style={{transform:areaOpen?"rotate(180deg)":"rotate(0deg)",display:"inline-block",transition:"transform .2s"}}>▼</span>
              </button>
              {/* Programs within area */}
              {areaOpen&&(
                <div className="divide-y divide-slate-100">
                  {areaGroups.map(g=>{
                    const gKey = g.name+"__"+(g.staff||"");
                    const gOpen = expandedGroups.has(gKey);
                    const latestSeason = [...g.seasons].sort((a,b)=>{
                      const ya=toCalYear(a.year),yb=toCalYear(b.year);
                      if(ya!==yb) return yb-ya;
                      const SO=["All Year","Winter","Fall","Summer","Spring"];
                      return SO.indexOf(a.season)-SO.indexOf(b.season);
                    })[0];
                    return(
                      <div key={gKey} className="bg-white" style={{borderTop:"2px solid #d1e4f0"}}>
                        {/* Program header row — always visible */}
                        <button onClick={()=>toggleGroup(gKey)}
                          className="w-full px-4 py-3 flex items-center justify-between text-left transition"
                          style={{background:"#EEF5FB",borderTop:"1px solid #d1e4f0"}}
                          onMouseEnter={e=>e.currentTarget.style.background="#E2EFF8"}
                          onMouseLeave={e=>e.currentTarget.style.background="#EEF5FB"}>
                          <div className="flex items-center gap-3 flex-wrap">
                            <span className="font-semibold text-slate-800 text-sm">{g.name}</span>
                            {g.staff&&<span className="text-xs text-slate-500">{g.staff}</span>}
                            <span className="text-xs px-2 py-0.5 rounded-full" style={{background:"rgba(0,169,206,0.1)",color:"#007A99"}}>
                              {g.seasons.length} season{g.seasons.length!==1?"s":""}
                            </span>
                            {latestSeason&&(
                              <span className="text-xs font-mono text-slate-600">
                                Latest: {latestSeason.season} FY {toFY(latestSeason.year)}
                                {latestSeason.costRecovery!=null&&<span className="ml-2 font-semibold" style={{color:latestSeason.costRecovery>=1?"#84BD00":latestSeason.costRecovery>=0.6?"#F6AB00":"#E35205"}}>{pct(latestSeason.costRecovery)} CR</span>}
                              </span>
                            )}
                          </div>
                          <span className="text-slate-400 text-xs shrink-0 ml-2" style={{transform:gOpen?"rotate(180deg)":"rotate(0deg)",display:"inline-block",transition:"transform .2s"}}>▼</span>
                        </button>
                        {/* Season detail table — shown when expanded */}
                        {gOpen&&(
                          <div className="overflow-x-auto border-t border-slate-100">
                            <table className="w-full text-sm">
                              <thead><tr className="bg-slate-50 text-xs text-slate-500 uppercase tracking-wider">
                                <th className="px-4 py-2 text-left font-semibold">Season</th>
                                <th className="px-4 py-2 text-left font-semibold">Fill Rate</th>
                                <th className="px-4 py-2 text-left font-semibold">Cost Recovery</th>
                                <th className="px-4 py-2 text-left font-semibold">Net P/(L)</th>
                                <th className="px-4 py-2 text-left font-semibold">Enrollment</th>
                                <th className="px-4 py-2 text-left font-semibold">Status</th>
                                <th className="px-4 py-2 text-left font-semibold">Trend</th>
                                <th className="px-4 py-2"/>
                              </tr></thead>
                              <tbody>{[...g.seasons].sort((a,b)=>{
                                const SO=["Spring","Summer","Fall","Winter","All Year"];
                                const ya=toCalYear(a.year),yb=toCalYear(b.year);
                                if(ya!==yb) return ya-yb;
                                return SO.indexOf(a.season)-SO.indexOf(b.season);
                              }).map((s,i)=>(
                                <tr key={s.id} className={`border-t border-slate-50 hover:bg-gray-100 ${i%2===0?"bg-white":"bg-slate-50/50"}`}>
                                  <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">{s.season} FY {toFY(s.year)}</td>
                                  <td className="px-4 py-2.5 font-mono text-xs">{pct(s.fillRate)}</td>
                                  <td className="px-4 py-2.5 font-mono text-xs">{pct(s.costRecovery)}</td>
                                  <td className={`px-4 py-2.5 font-mono text-xs font-semibold ${s.profitLoss>=0?"text-green-700":"text-red-600"}`}>{dollar(s.profitLoss)}</td>
                                  <td className="px-4 py-2.5 font-mono text-xs">{s.act_enrollment||0}</td>
                                  <td className="px-4 py-2.5"><Badge status={s.status}/></td>
                                  <td className="px-4 py-2.5 text-slate-700 text-xs">{s.trend}</td>
                                  <td className="px-4 py-2.5"><button onClick={()=>onEdit(s)} className="text-xs text-slate-700 hover:text-slate-800">Edit</button></td>
                                </tr>
                              ))}</tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        });
      })()}
    </div>
  );
}

// ─── Program Form ─────────────────────────────────────────────────────────────


const CB_COST_CATEGORIES = [
  "Program Supplies","Office Supplies","Staff Shirts","Kid Shirts",
  "MIS / Technology","Staffing","Other",
];



// ─── Sub-Program / Session Tracker ───────────────────────────────────────────
function SubProgramTracker({programs,onChange,umbrellaRevenue,umbrellaCost}){
  const [open,setOpen]=useState(false);
  const [showFinancials,setShowFinancials]=useState(false);
  const list=Array.isArray(programs)?programs:[];

  const QUARTERS=["Spring","Summer","Fall","Winter","QA (May–Jul)","QB (Aug–Oct)","QC (Nov–Jan)","QD (Feb–Apr)"];
  const TRENDS=["—","Growing","Stable","Declining","New"];

  function addRow(){
    const quarter=(()=>{const m=new Date().getMonth();return m>=2&&m<=4?"Spring":m>=5&&m<=7?"Summer":m>=8&&m<=10?"Fall":"Winter";})();
    onChange([...list,{id:Date.now(),label:"",day:"",time:"",capacity:0,enrollment:0,waitlist:0,fee:"",trend:"—",quarter,notes:"",instructor_cost:"",supplies_cost:"",misc_revenue:"",facility_hours:"",contractor_split:"",updatedAt:new Date().toISOString()}]);
  }
  function updateRow(id,field,val){
    onChange(list.map(r=>r.id===id?{...r,[field]:val,updatedAt:new Date().toISOString()}:r));
  }
  function removeRow(id){
    onChange(list.filter(r=>r.id!==id));
  }

  const totalCap   = list.reduce((a,r)=>a+(parseInt(r.capacity)||0),0);
  const totalEnr   = list.reduce((a,r)=>a+(parseInt(r.enrollment)||0),0);
  const totalWait  = list.reduce((a,r)=>a+(parseInt(r.waitlist)||0),0);
  const overallFill= totalCap>0?(totalEnr/totalCap)*100:0;
  const struggling = list.filter(r=>r.capacity>0&&Math.round((r.enrollment/r.capacity)*100)<60&&r.label);
  const full       = list.filter(r=>r.capacity>0&&Math.round((r.enrollment/r.capacity)*100)>=100);
  const staleRows  = list.filter(r=>r.updatedAt&&((Date.now()-new Date(r.updatedAt).getTime())>90*24*60*60*1000));

  // Financial rollup across sessions
  const sessionTotals = list.reduce((acc,r)=>{
    const fee    = parseFloat(r.fee)||0;
    const enr    = parseInt(r.enrollment)||0;
    const misc   = parseFloat(r.misc_revenue)||0;
    const inst   = parseFloat(r.instructor_cost)||0;
    const supp   = parseFloat(r.supplies_cost)||0;
    const facHrs = parseFloat(r.facility_hours)||0;
    const fac         = facHrs * 3;
    const splitPct    = parseFloat(r.contractor_split)||0;
    const rev         = (fee * enr) + misc;
    const contractAmt = splitPct>0 ? rev*(splitPct/100) : 0;
    const cost        = inst + supp + fac + contractAmt;
    return {
      rev:  acc.rev  + rev,
      cost: acc.cost + cost,
      profit: acc.profit + (rev - cost),
    };
  },{rev:0, cost:0, profit:0});

  const umbRev  = parseFloat(umbrellaRevenue)||0;
  const umbCost = parseFloat(umbrellaCost)||0;
  const hasIncode = umbRev>0||umbCost>0;

  return(
    <div className="rounded border border-slate-200 overflow-hidden">
      <button onClick={()=>setOpen(o=>!o)}
        className="w-full px-4 py-3 flex items-center justify-between text-left bg-slate-50 hover:bg-gray-200 transition">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-bold text-slate-800">📋 Individual Classes / Sessions</span>
            {list.length>0&&<span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{background:"#F5E6EF",color:"#3730a3"}}>{list.length} class{list.length!==1?"es":""}</span>}
            {totalWait>0&&<span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{background:"#FEF4DC",color:"#8A5E00"}}>⚡ {totalWait} waitlisted</span>}
            {struggling.length>0&&<span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{background:"#FDF0E6",color:"#E35205"}}>⚠ {struggling.length} below 60%</span>}
            {staleRows.length>0&&<span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{background:"#f1f5f9",color:"#64748b"}}>🕐 {staleRows.length} stale</span>}
            {sessionTotals.rev>0&&<span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{background:sessionTotals.profit>=0?"#EEF5E0":"#FDF0E6",color:sessionTotals.profit>=0?"#4A6B00":"#E35205"}}>Est. {sessionTotals.profit>=0?"+":""}{sessionTotals.profit<0?"(":""}{Math.abs(Math.round(sessionTotals.profit)).toLocaleString()}{sessionTotals.profit<0?")":" net"}</span>}
          </div>
          <div className="text-xs text-slate-700 mt-0.5">Track enrollment, estimated financials, and trends per class — update each quarter</div>
        </div>
        <span className="text-slate-700 text-xs font-bold ml-4 shrink-0" style={{transform:open?"rotate(180deg)":"rotate(0deg)",display:"inline-block",transition:"transform .2s"}}>▼</span>
      </button>

      {open&&(
        <div className="p-4 space-y-4">

          {/* Summary bar */}
          {list.length>0&&(
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                {label:"Overall Fill",value:totalCap>0?Math.round(overallFill)+"%":"—",color:overallFill>=70?"#84BD00":overallFill>=60?"#F6AB00":"#E35205"},
                {label:"Total Enrolled",value:`${totalEnr} / ${totalCap}`,color:"#5C462B"},
                {label:"On Waitlists",value:totalWait>0?totalWait:"None",color:totalWait>0?"#F6AB00":"#84BD00"},
                {label:"Classes at Risk",value:struggling.length>0?struggling.length+" class"+(struggling.length!==1?"es":""):"None",color:struggling.length>0?"#E35205":"#84BD00"},
              ].map(s=>(
                <div key={s.label} className="rounded p-2.5 text-center" style={{background:"rgba(0,0,0,0.025)",border:"1px solid rgba(0,0,0,0.06)"}}>
                  <div className="text-xs text-slate-500 mb-0.5">{s.label}</div>
                  <div className="text-sm font-bold" style={{color:s.color}}>{s.value}</div>
                </div>
              ))}
            </div>
          )}

          {/* Financial snapshot — only when financials exist */}
          {(sessionTotals.rev>0||sessionTotals.cost>0)&&(
            <div className="rounded overflow-hidden" style={{border:"1px solid rgba(0,169,206,0.2)"}}>
              <div className="px-4 py-2 flex items-center justify-between" style={{background:"rgba(0,169,206,0.06)"}}>
                <div className="text-xs font-bold uppercase tracking-wider" style={{color:"#00A9CE"}}>Estimated Financial Summary — All Classes</div>
                <div className="text-xs text-slate-500">Supervisor estimates · not tied to Incode</div>
              </div>
              <div className="px-4 py-3 grid grid-cols-3 gap-4 sm:grid-cols-6">
                {[
                  {label:"Est. Revenue",value:"$"+Math.round(sessionTotals.rev).toLocaleString(),color:"#84BD00"},
                  {label:"Est. Costs",value:"$"+Math.round(sessionTotals.cost).toLocaleString(),color:"#E35205"},
                  {label:"Est. Net",value:sessionTotals.profit<0?"-$"+Math.abs(Math.round(sessionTotals.profit)).toLocaleString():"$"+Math.round(sessionTotals.profit).toLocaleString(),color:sessionTotals.profit>=0?"#84BD00":"#E35205"},
                  {label:"Direct CR (no overhead/FT)",value:sessionTotals.cost>0?Math.round(sessionTotals.rev/sessionTotals.cost*100)+"%":"—",color:sessionTotals.cost>0&&sessionTotals.rev>=sessionTotals.cost?"#84BD00":"#F6AB00"},
                  ...(hasIncode?[
                    {label:"Incode Revenue",value:"$"+Math.round(umbRev).toLocaleString(),color:"#5C462B"},
                    {label:"Est. vs Incode",value:umbRev>0?Math.round(sessionTotals.rev/umbRev*100)+"%":"—",color:umbRev>0&&Math.abs(sessionTotals.rev-umbRev)/umbRev<0.15?"#84BD00":"#F6AB00",sub:"of Incode revenue"},
                  ]:[]),
                ].map(s=>(
                  <div key={s.label} className="text-center">
                    <div className="text-xs text-slate-500 mb-0.5">{s.label}</div>
                    <div className="text-sm font-bold" style={{color:s.color}}>{s.value}</div>
                    {s.sub&&<div className="text-xs text-slate-400">{s.sub}</div>}
                  </div>
                ))}
              </div>
              {hasIncode&&Math.abs(sessionTotals.rev-umbRev)/Math.max(umbRev,1)>0.2&&sessionTotals.rev>0&&(
                <div className="px-4 py-2 text-xs border-t" style={{borderColor:"rgba(0,169,206,0.15)",color:"#8A5E00",background:"#FFFBF0"}}>
                  ⚠ Session estimates are {Math.round(Math.abs(sessionTotals.rev-umbRev)/Math.max(umbRev,1)*100)}% {sessionTotals.rev>umbRev?"above":"below"} Incode revenue — check that all classes and fees are entered correctly.
                </div>
              )}
            </div>
          )}

          {/* Alerts */}
          {struggling.length>0&&(
            <div className="rounded px-3 py-2.5 text-xs" style={{background:"#FDF0E6",border:"1px solid rgba(227,82,5,0.2)"}}>
              <span className="font-bold" style={{color:"#E35205"}}>Below 60% fill: </span>
              <span className="text-slate-700">{struggling.map(r=>r.label).join(", ")} — consider adjusting capacity, marketing, or schedule.</span>
            </div>
          )}
          {full.length>0&&(
            <div className="rounded px-3 py-2.5 text-xs" style={{background:"#EEF5E0",border:"1px solid rgba(132,189,0,0.3)"}}>
              <span className="font-bold" style={{color:"#4A6B00"}}>At capacity: </span>
              <span className="text-slate-700">{full.map(r=>r.label+(r.waitlist>0?` (${r.waitlist} waitlisted)`:"")).join(", ")} — consider adding a section.</span>
            </div>
          )}
          {staleRows.length>0&&(
            <div className="rounded px-3 py-2.5 text-xs" style={{background:"#f1f5f9",border:"1px solid #e2e8f0"}}>
              <span className="font-bold text-slate-700">Needs update: </span>
              <span className="text-slate-700">{staleRows.map(r=>r.label||"Unnamed").join(", ")} — last updated more than 90 days ago.</span>
            </div>
          )}

          {/* Toggle financials columns */}
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Classes</div>
            <button onClick={()=>setShowFinancials(f=>!f)}
              className="text-xs font-semibold px-3 py-1 rounded border transition"
              style={showFinancials?{background:"#00A9CE",color:"#fff",borderColor:"#00A9CE"}:{borderColor:"#e2e8f0",color:"#64748b"}}>
              {showFinancials?"Hide":"Show"} Estimated Financials
            </button>
          </div>

          {/* Table */}
          {list.length>0&&(
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider">
                    <th className="px-2 py-1.5 text-left font-semibold">Class / Section</th>
                    <th className="px-2 py-1.5 text-left font-semibold">Season / Quarter</th>
                    <th className="px-2 py-1.5 text-left font-semibold">Day / Time</th>
                    <th className="px-2 py-1.5 text-center font-semibold">Cap.</th>
                    <th className="px-2 py-1.5 text-center font-semibold">Enr.</th>
                    <th className="px-2 py-1.5 text-center font-semibold">Wait</th>
                    <th className="px-2 py-1.5 text-center font-semibold">Fill</th>
                    <th className="px-2 py-1.5 text-center font-semibold">Trend</th>
                    {showFinancials&&<>
                      <th className="px-2 py-1.5 text-right font-semibold" style={{borderLeft:"2px solid #e2e8f0"}}>Fee/Person</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Est. Rev.</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Misc Rev.</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Instructor/Staff</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Contractor %</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Supplies</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Fac. Hrs</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Est. Net</th>
                    </>}
                    <th className="px-2 py-1.5 text-left font-semibold">Notes</th>
                    <th className="px-2 py-1.5"/>
                  </tr>
                </thead>
                <tbody>{list.map((r,i)=>{
                  const fill       = r.capacity>0?Math.round((r.enrollment/r.capacity)*100):null;
                  const fillColor  = fill!=null?(fill>=70?"#84BD00":fill>=60?"#F6AB00":"#E35205"):"#94a3b8";
                  const trendColor = {"Growing":"#84BD00","Stable":"#64748b","Declining":"#E35205","New":"#00A9CE","—":"#94a3b8"}[r.trend]||"#94a3b8";
                  const isStale    = r.updatedAt&&((Date.now()-new Date(r.updatedAt).getTime())>90*24*60*60*1000);
                  const fee        = parseFloat(r.fee)||0;
                  const enr        = parseInt(r.enrollment)||0;
                  const miscRev    = parseFloat(r.misc_revenue)||0;
                  const instCost   = parseFloat(r.instructor_cost)||0;
                  const suppCost   = parseFloat(r.supplies_cost)||0;
                  const facHrs      = parseFloat(r.facility_hours)||0;
                  const facCost     = facHrs * 3;
                  const splitPct    = parseFloat(r.contractor_split)||0;
                  const estRev      = (fee * enr) + miscRev;
                  const contractAmt = splitPct>0 ? estRev*(splitPct/100) : 0;
                  const estCost     = instCost + suppCost + facCost + contractAmt;
                  const estNet     = estRev - estCost;
                  const hasFinData = fee>0||instCost>0||suppCost>0||facHrs>0||splitPct>0;

                  return(
                    <tr key={r.id} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"} ${isStale?"opacity-60":""}`}>
                      <td className="px-2 py-1.5 min-w-32">
                        <input value={r.label} onChange={e=>updateRow(r.id,"label",e.target.value)}
                          placeholder="e.g. Brushstrokes" autoComplete="off"
                          className="w-full rounded border border-slate-200 px-2 py-1 text-xs focus:outline-none focus:ring-1"/>
                      </td>
                      <td className="px-2 py-1.5">
                        <select value={r.quarter||""} onChange={e=>updateRow(r.id,"quarter",e.target.value)}
                          className="rounded border border-slate-200 px-1 py-1 text-xs bg-white focus:outline-none focus:ring-1">
                          <option value="">—</option>
                          {QUARTERS.map(q=><option key={q}>{q}</option>)}
                        </select>
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex gap-1">
                          <input value={r.day} onChange={e=>updateRow(r.id,"day",e.target.value)}
                            placeholder="Mon" className="w-12 rounded border border-slate-200 px-1 py-1 text-xs focus:outline-none focus:ring-1"/>
                          <input value={r.time} onChange={e=>updateRow(r.id,"time",e.target.value)}
                            placeholder="5pm" className="w-14 rounded border border-slate-200 px-1 py-1 text-xs focus:outline-none focus:ring-1"/>
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <input type="number" min={0} value={r.capacity||""} onChange={e=>updateRow(r.id,"capacity",parseInt(e.target.value)||0)}
                          className="w-12 rounded border border-slate-200 px-1 py-1 text-xs text-center focus:outline-none focus:ring-1" style={{MozAppearance:"textfield"}}/>
                      </td>
                      <td className="px-2 py-1.5">
                        <input type="number" min={0} value={r.enrollment||""} onChange={e=>updateRow(r.id,"enrollment",parseInt(e.target.value)||0)}
                          className="w-12 rounded border border-slate-200 px-1 py-1 text-xs text-center focus:outline-none focus:ring-1" style={{MozAppearance:"textfield"}}/>
                      </td>
                      <td className="px-2 py-1.5">
                        <input type="number" min={0} value={r.waitlist||""} onChange={e=>updateRow(r.id,"waitlist",parseInt(e.target.value)||0)}
                          className="w-12 rounded border border-slate-200 px-1 py-1 text-xs text-center focus:outline-none focus:ring-1" style={{MozAppearance:"textfield"}}/>
                      </td>
                      <td className="px-2 py-1.5 text-center font-bold whitespace-nowrap" style={{color:fillColor}}>
                        {fill!=null?fill+"%":"—"}
                        {r.waitlist>0&&<span className="ml-1 text-amber-500">⚡</span>}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <select value={r.trend||"—"} onChange={e=>updateRow(r.id,"trend",e.target.value)}
                          className="rounded border border-slate-200 px-1 py-1 text-xs bg-white focus:outline-none focus:ring-1"
                          style={{color:trendColor,fontWeight:"600"}}>
                          {TRENDS.map(t=><option key={t}>{t}</option>)}
                        </select>
                      </td>
                      {showFinancials&&<>
                        <td className="px-2 py-1.5" style={{borderLeft:"2px solid #e2e8f0"}}>
                          <div className="flex items-center">
                            <span className="text-slate-400 mr-0.5">$</span>
                            <input type="number" min={0} value={r.fee||""} onChange={e=>updateRow(r.id,"fee",e.target.value)}
                              placeholder="0" className="w-16 rounded border border-slate-200 px-1 py-1 text-xs text-right focus:outline-none focus:ring-1" style={{MozAppearance:"textfield"}}/>
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono font-semibold" style={{color:"#84BD00"}}>
                          {fee>0&&enr>0?"$"+(fee*enr).toLocaleString():"—"}
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex items-center">
                            <span className="text-slate-400 mr-0.5">$</span>
                            <input type="number" min={0} value={r.misc_revenue||""} onChange={e=>updateRow(r.id,"misc_revenue",parseFloat(e.target.value)||0)}
                              placeholder="0" title="Other revenue (grants, donations, etc.)" className="w-16 rounded border border-slate-200 px-1 py-1 text-xs text-right focus:outline-none focus:ring-1" style={{MozAppearance:"textfield"}}/>
                          </div>
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex items-center">
                            <span className="text-slate-400 mr-0.5">$</span>
                            <input type="number" min={0} value={r.instructor_cost||""} onChange={e=>updateRow(r.id,"instructor_cost",parseFloat(e.target.value)||0)}
                              placeholder="0" title="Instructor wages or contract cost" className="w-16 rounded border border-slate-200 px-1 py-1 text-xs text-right focus:outline-none focus:ring-1" style={{MozAppearance:"textfield"}}/>
                          </div>
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex items-center gap-1">
                            <input type="number" min={0} max={100} step={1} value={r.contractor_split||""} onChange={e=>updateRow(r.id,"contractor_split",parseFloat(e.target.value)||0)}
                              placeholder="%" title="Contractor keeps this % of revenue. Auto-calculates." className="w-12 rounded border border-slate-200 px-1 py-1 text-xs text-right focus:outline-none focus:ring-1" style={{MozAppearance:"textfield"}}/>
                            <span className="text-slate-400 text-xs">%</span>
                          </div>
                          {splitPct>0&&estRev>0&&<div className="text-xs text-right" style={{color:"#E35205"}}>-${Math.round(contractAmt).toLocaleString()}</div>}
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex items-center">
                            <span className="text-slate-400 mr-0.5">$</span>
                            <input type="number" min={0} value={r.supplies_cost||""} onChange={e=>updateRow(r.id,"supplies_cost",parseFloat(e.target.value)||0)}
                              placeholder="0" title="Supplies, materials, etc." className="w-16 rounded border border-slate-200 px-1 py-1 text-xs text-right focus:outline-none focus:ring-1" style={{MozAppearance:"textfield"}}/>
                          </div>
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex items-center gap-1">
                            <input type="number" min={0} step={0.5} value={r.facility_hours||""} onChange={e=>updateRow(r.id,"facility_hours",parseFloat(e.target.value)||0)}
                              placeholder="0" title="Facility hours used by this class ($3/hr)" className="w-12 rounded border border-slate-200 px-1 py-1 text-xs text-right focus:outline-none focus:ring-1" style={{MozAppearance:"textfield"}}/>
                            <span className="text-slate-400 text-xs">hrs</span>
                          </div>
                          {facHrs>0&&<div className="text-xs text-slate-400 text-right">${(facHrs*3).toFixed(0)}</div>}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono font-bold whitespace-nowrap"
                          style={{color:!hasFinData?"#94a3b8":estNet>=0?"#84BD00":"#E35205"}}>
                          {!hasFinData?"—":estNet<0?"-$"+Math.abs(Math.round(estNet)).toLocaleString():"$"+Math.round(estNet).toLocaleString()}
                        </td>
                      </>}
                      <td className="px-2 py-1.5 min-w-36">
                        <input value={r.notes||""} onChange={e=>updateRow(r.id,"notes",e.target.value)}
                          placeholder="e.g. instructor changed" autoComplete="off"
                          className="w-full rounded border border-slate-200 px-2 py-1 text-xs focus:outline-none focus:ring-1"/>
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        {isStale&&<span title="Not updated in 90+ days" className="text-slate-400 mr-1">🕐</span>}
                        <button onClick={()=>removeRow(r.id)} className="text-red-300 hover:text-red-500 text-xs font-bold">✕</button>
                      </td>
                    </tr>
                  );
                })}</tbody>
                {showFinancials&&list.length>1&&(
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 bg-slate-50">
                      <td className="px-2 py-2 font-bold text-slate-700 text-xs" colSpan={9}>Totals</td>
                      <td className="px-2 py-2 text-right font-mono font-bold text-xs" style={{color:"#84BD00"}}>${Math.round(sessionTotals.rev).toLocaleString()}</td>
                      <td/>
                      <td/>
                      <td/>
                      <td/>
                      <td className="px-2 py-2 text-right font-mono font-bold text-xs" style={{color:sessionTotals.profit>=0?"#84BD00":"#E35205"}}>
                        {sessionTotals.profit<0?"-$"+Math.abs(Math.round(sessionTotals.profit)).toLocaleString():"$"+Math.round(sessionTotals.profit).toLocaleString()}
                      </td>
                      <td colSpan={2}/>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}

          <div className="flex items-center justify-between">
            <button onClick={addRow}
              className="text-xs font-semibold flex items-center gap-1.5 px-3 py-1.5 rounded border transition"
              style={{color:"#00A9CE",borderColor:"rgba(0,169,206,0.3)",background:"rgba(0,169,206,0.04)"}}>
              + Add Class / Session
            </button>
            {list.length>0&&(
              <div className="text-xs text-slate-500">
                Last updated: {(()=>{
                  const dates=list.filter(r=>r.updatedAt).map(r=>new Date(r.updatedAt));
                  if(!dates.length) return "—";
                  return new Date(Math.max(...dates)).toLocaleDateString();
                })()}
              </div>
            )}
          </div>
          <p className="text-xs text-slate-500">Estimated financials are supervisor best-estimates — not tied to Incode. The main Budget/Actuals tabs above hold the official numbers. Use these to spot which classes may need attention before the season ends.</p>
        </div>
      )}
    </div>
  );
}


function ProgramForm({initial,staffName,isManager,programs=[],onSave,onSaveAndStay,onDelete,onArchive,onDuplicate,onCancel,onOpenReviews,onBackToReview=null,saving}) {
  const [p,setP]             = useState(()=> initial ? {...cleanForDB(initial), decision_log: initial.decision_log||[], other1_label: initial.other1_label||"Other Direct Costs", other2_label: initial.other2_label||"Other Direct Costs 2"} : newProgram(staffName));
  const set                  = k => v => setP(prev=>({...prev,[k]:v}));
  const [sec,setSec]         = useState("info");
  const [confirm,setConfirm]         = useState(false);
  const [confirmArchive,setConfirmArchive] = useState(false);
  const [logEntry,setLogEntry] = useState("");
  const [dirty,setDirty]     = useState(false);
  const isNew                = !initial;
  const canEdit              = p.staff_name===staffName||!initial||isManager;

  // Compute this staff member's total workload across all their OTHER programs
  const staffTotalWL = useMemo(()=>{
    if(!isManager||!p.staff_name) return 0;
    return programs
      .filter(prog=>!prog.is_archived&&prog.id!==p.id&&toFY(prog.year)===toFY(p.year))
      .reduce((sum,prog)=>{
        const isPrimary = prog.staff_name===p.staff_name;
        const isCoStaff = prog.co_staff_name===p.staff_name;
        if(!isPrimary&&!isCoStaff) return sum;
        const cust=parseFloat(prog.ant_custom_workload)||0;
        const typePct=prog.ant_program_type&&prog.ant_program_type!=="Custom"
          ? (PROGRAM_TYPES.find(t=>t.label===prog.ant_program_type)?.pct||0)*100 : 0;
        const totalWL = cust>0?cust:typePct;
        const coShare = parseFloat(prog.co_staff_workload_pct)||0;
        if(isCoStaff) return sum+coShare;
        return sum+Math.max(0, totalWL - coShare);
      },0);
  },[programs,p.staff_name,p.id,p.year]);

  const thisWL = parseFloat(p.ant_custom_workload)>0
    ? parseFloat(p.ant_custom_workload)
    : p.ant_program_type&&p.ant_program_type!=="Custom"
      ? (PROGRAM_TYPES.find(t=>t.label===p.ant_program_type)?.pct||0)*100 : 0;
  const projectedWL = staffTotalWL + thisWL;
  const k                    = calcKPIs(p);
  const hasActuals           = k.hasActuals;
  const lastUpdated          = initial?.updated_at||initial?.created_at;
  const svcTarget            = getSvcTarget(p.service_category, k.costRecovery);
  const log                  = Array.isArray(p.decision_log) ? p.decision_log : [];

  // Track dirty state
  const setField = key => val => { setP(prev=>({...prev,[key]:val})); setDirty(true); };

  // Keyboard shortcut: Escape = back (with confirm if dirty), Ctrl/Cmd+S = save
  useEffect(()=>{
    const handler = e => {
      if((e.ctrlKey||e.metaKey)&&e.key==="s"){ e.preventDefault(); if(canEdit&&p.name&&!saving) handleSave(); }
      if(e.key==="Escape"){ handleBack(); }
    };
    window.addEventListener("keydown",handler);
    return ()=>window.removeEventListener("keydown",handler);
  });

  const handleBack = () => {
    if(dirty && !window.confirm("You have unsaved changes. Leave anyway?")) return;
    onCancel();
  };

  const handleSave = () => {
    saveLastUsed(staffName, {area:p.area, season:p.season, year:p.year, classification:p.classification, service_category:p.service_category, program_type:p.ant_program_type});
    setDirty(false);
    onSave(p);
  };

  const addLogEntry = () => {
    if(!logEntry.trim()) return;
    const entry = {date: new Date().toISOString(), author: staffName, text: logEntry.trim()};
    const updated = [entry, ...log];
    setP(prev=>({...prev, decision_log: updated}));
    setLogEntry("");
    setDirty(true);
  };

  const tabs = [{id:"info",label:"Program Info"},{id:"budgeted",label:p.ant_enrollment>0||p.ant_revenue>0?"Budgeted ✓":"Budgeted"},{id:"actuals",label:p.act_enrollment>0||p.act_revenue>0?"Actuals ✓":"Actuals"},{id:"summary",label:"Summary"},...(isManager?[{id:"pricing",label:"💰 Pricing"}]:[]),{id:"log",label:`Log${log.length>0?" ("+log.length+")":""}`}];

  return (
    <div className="space-y-4">
      {confirm&&(
        <ConfirmModal
          message={`Permanently delete "${p.name}"? This cannot be undone.`}
          onConfirm={()=>onDelete(p.id)}
          onCancel={()=>setConfirm(false)}
        />
      )}
      {confirmArchive&&(
        <ConfirmModal
          message={p.is_archived ? `Restore "${p.name}" to active programs?` : `Archive "${p.name}"? It will be hidden from dashboards and reports but can be restored later.`}
          onConfirm={()=>onArchive(p.id, !p.is_archived)}
          onCancel={()=>setConfirmArchive(false)}
          confirmLabel={p.is_archived?"Restore":"Archive"}
          confirmColor={p.is_archived?"#84BD00":"#64748b"}
        />
      )}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-slate-800">{isNew?"Add Program":"Edit Program"}</h2>
            {dirty&&<span className="text-xs bg-amber-100  px-2 py-0.5 rounded-full font-medium">Unsaved</span>}
          </div>
          {lastUpdated&&<div className="text-xs text-slate-700 mt-0.5">Last updated {new Date(lastUpdated).toLocaleDateString()}</div>}
        </div>
        <button onClick={handleBack} className="text-sm text-slate-700 hover:text-slate-700">Back</button>
      </div>

      {p.is_archived&&(
        <div className="bg-gray-200 border border-gray-200 rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-sm text-slate-700 font-medium">📦 This program is archived and hidden from dashboards and reports.</span>
          {canEdit&&<button onClick={()=>setConfirmArchive(true)} className="text-sm font-semibold text-green-700 hover:underline">Restore</button>}
        </div>
      )}
      {!canEdit&&(
        <div className=" border border-amber-200 rounded-lg px-4 py-3 text-sm font-bold">
          This program was entered by <strong>{p.staff_name}</strong>. View only.
        </div>
      )}
      {!hasActuals&&!isNew&&(
        <div className="rounded border-2 px-5 py-5 flex items-start gap-4"
          style={{background:"#F0F9FB",borderColor:"rgba(0,169,206,0.3)"}}>
          <span className="text-2xl shrink-0">📋</span>
          <div className="flex-1">
            <div className="font-bold text-amber-800 text-base mb-1">No actuals entered yet</div>
            <div className="font-bold text-sm mb-3">Once your program has run, come back and fill in the Actuals tab — enrollment, revenue, and any direct costs. This unlocks your cost recovery analysis, fee gap, and suggested pricing on the Summary tab.</div>
            <button onClick={()=>setSec("actuals")}
              className="inline-flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-lg text-white transition"
              style={{backgroundColor:"#00A9CE",color:"#5C462B"}}>
              Go to Actuals tab →
            </button>
          </div>
        </div>
      )}

      {/* Service category target banner */}
      {svcTarget&&hasActuals&&(()=>{
        const exceedsTarget=svcTarget.expectSubsidy&&k.costRecovery>svcTarget.max+0.01;
        const bannerClass=svcTarget.onTarget?"bg-green-50 border-green-200 text-green-800":exceedsTarget?"border-teal-200 text-teal-800":"border-amber-200 text-amber-800";
        return(
          <div className={`rounded-lg px-4 py-2.5 flex items-center gap-3 border text-sm ${bannerClass}`} style={exceedsTarget?{background:"#f0fdfa"}:{}}>
            <span className="text-base">{svcTarget.onTarget||exceedsTarget?"✓":"⚠"}</span>
            <div>
              <span className="font-semibold">{p.service_category} target: {svcTarget.label}</span>
              <span className="ml-2 font-normal opacity-75">— Actual cost recovery: {pct(k.costRecovery)}</span>
              {exceedsTarget&&<span className="ml-2 font-bold" style={{color:"#0d9488"}}>Exceeds target.</span>}
              {!svcTarget.onTarget&&!exceedsTarget&&<span className="ml-2 font-bold font-medium">Not yet on target.</span>}
            </div>
          </div>
        );
      })()}

      <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
        <div className="flex border-b border-slate-100 overflow-x-auto scrollbar-none">
          {tabs.map(s=>(
            <button key={s.id} onClick={()=>setSec(s.id)}
              className={`px-3 py-3 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition ${sec===s.id?"font-semibold":"border-transparent text-slate-700 hover:text-slate-700"}`}
              style={sec===s.id?{borderColor:"#00A9CE",color:"#00A9CE"}:{color:"#6B5744"}}>{s.label}</button>
          ))}
        </div>
        {!isNew&&p.name&&(
          <div className="px-5 py-2 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-700 truncate">{p.name}</span>
            {p.area&&<span className="text-xs text-slate-400">·</span>}
            {p.area&&<span className="text-xs text-slate-700">{p.area}</span>}
            {p.season&&p.year&&<><span className="text-xs text-slate-400">·</span><span className="text-xs text-slate-700">{p.season} FY {toFY(p.year)}</span></>}
            {onBackToReview&&(
              <button type="button" onClick={onBackToReview}
                className="ml-auto text-xs font-bold px-2.5 py-1 rounded shrink-0"
                style={{background:"#007A99",color:"#fff",border:"1px solid #007A99"}}
                title="Go back to the review you were on, exactly where you left it">← Back to review</button>
            )}
            {onOpenReviews&&(
              <button type="button" onClick={()=>onOpenReviews(p)}
                className={(onBackToReview?"":"ml-auto ")+"text-xs font-bold px-2.5 py-1 rounded shrink-0"}
                style={{background:"#E6F6FB",color:"#007A99",border:"1px solid rgba(0,169,206,0.35)"}}
                title="See past reviews for this program or start a new one">📋 Program Reviews →</button>
            )}
          </div>
        )}
        <div className="p-5">
          {sec==="info"&&(
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Inp label="Program Name"        value={p.name}                 onChange={setField("name")}              required placeholder="e.g. Youth Basketball"/>
                <Inp label="Staff Member"        value={p.staff_name}           onChange={setField("staff_name")}        required placeholder="Your name"/>
                <Inp label="Co-Staff (optional)" value={p.co_staff_name||""}    onChange={setField("co_staff_name")}     placeholder="Second staff member"/>
                {p.co_staff_name&&(
                  <Inp label="Co-Staff Workload Split (%)" type="number" min={0} max={100}
                    value={p.co_staff_workload_pct||""}
                    onChange={v=>{const pct=parseFloat(v)||0;setField("co_staff_workload_pct")(pct);}}
                    hint={(()=>{const total=parseFloat(p.ant_custom_workload)||(p.ant_program_type&&p.ant_program_type!=="Custom"?(PROGRAM_TYPES.find(t=>t.label===p.ant_program_type)?.pct||0)*100:0);const coShare=parseFloat(p.co_staff_workload_pct)||0;const primaryShare=Math.max(0,total-coShare);return `${p.staff_name||"Primary"}: ${primaryShare.toFixed(1)}% · ${p.co_staff_name}: ${coShare.toFixed(1)}% · Total program: ${total.toFixed(1)}%`;})()}/>
                )}
                <Inp label="Area"                value={p.area}                 onChange={setField("area")}              options={AREAS}/>
                <div>
                  <Inp label="Season"              value={p.season}               onChange={v=>{setField("season")(v);setField("budget_mode")(v==="All Year"?"annual":"seasonal");}}  options={SEASONS}/>
                  {p.season==="All Year"&&(
                    <div className="mt-1 px-3 py-2 rounded-lg bg-blue-50 border border-blue-100 text-xs text-blue-700">
                      <span className="font-bold">Annual Budget Mode.</span> Costs and revenue are for the full year. Fill rate and cost recovery are calculated normally — but in dashboard filters, this program shows under "All Year" rather than a specific season.
                    </div>
                  )}
                </div>
                <Inp label="Year"                value={p.year}                 onChange={setField("year")}              options={YEARS}/>
                <Inp label="Classification"      value={p.classification}       onChange={setField("classification")}    options={CLASSIFICATIONS}/>
                <div>
                  <Inp label="Service Category"  value={p.service_category||""} onChange={setField("service_category")} options={["",...SERVICE_CATEGORIES]}/>
                  {p.service_category&&SVC_TARGET_MAP[p.service_category]&&(
                    <div className="mt-1 text-xs text-slate-700">Target: <span className="font-semibold text-slate-700">{SVC_TARGET_MAP[p.service_category].label}</span></div>
                  )}
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="flex items-start gap-3 cursor-pointer p-3 rounded border border-slate-200 hover:bg-slate-50 transition">
                  <input type="checkbox" checked={!!p.is_umbrella} onChange={e=>{setP(prev=>({...prev,is_umbrella:e.target.checked}));setDirty(true);}} className="mt-0.5 shrink-0"/>
                  <div>
                    <div className="text-sm font-semibold text-slate-800">Umbrella Program</div>
                    <div className="text-xs text-slate-700 mt-0.5 leading-relaxed">Check this if multiple classes share one Incode budget line (e.g. Visual Arts covers Brushstrokes, Sewing, and Fashion Design). Use the Sessions tab in Actuals to track enrollment per class. See Guide &amp; Resources → 📐 How to Set Up Programs for guidance.</div>
                  </div>
                </label>
                {p.is_umbrella&&(
                  <div className="mt-2 rounded px-4 py-3 text-xs leading-relaxed" style={{background:"rgba(0,169,206,0.07)",border:"1px solid rgba(0,169,206,0.25)"}}>
                    <div className="font-bold mb-1" style={{color:"#007A99"}}>☂ What happens next</div>
                    <div className="text-slate-700 space-y-1">
                      <div>1. <strong>Save this program</strong> with your budget numbers in the Budgeted and Actuals tabs — these represent the combined total for all classes under this umbrella.</div>
                      <div>2. <strong>Open the Actuals tab</strong> → scroll to <em>Individual Classes / Sessions</em> → add a row for each class (Brushstrokes, Sewing, Fashion Design, etc.).</div>
                      <div>3. <strong>Update each quarter</strong> — enter current enrollment, waitlist, and trend per class. The financial estimates are optional but useful for spotting which classes need attention.</div>
                      <div className="pt-1 text-slate-500">The program card in the Programs list will show an Umbrella badge and surface any classes below 60% fill automatically.</div>
                    </div>
                  </div>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Notes</label>
                <textarea className="mt-1 w-full rounded border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 resize-none" rows={3}
                  placeholder="Strategy notes, drivers, multi-year context..."
                  value={p.notes||""} onChange={e=>{setP(prev=>({...prev,notes:e.target.value}));setDirty(true);}}/>
              </div>
              {/* Growth goal earmark: new program this year, or a program the staff member is growing */}
              <div className="sm:col-span-2">
                {(()=>{
                  const gcfg=getFyConfig(p.year);
                  const prior=priorFY(p.year);
                  const priorRec=programs.find(x=>!x.is_archived&&!x.is_deleted&&x.year===prior&&(x.name||"").trim().toLowerCase()===(p.name||"").trim().toLowerCase()&&x.season===p.season)
                    ||programs.find(x=>!x.is_archived&&!x.is_deleted&&x.year===prior&&(x.name||"").trim().toLowerCase()===(p.name||"").trim().toLowerCase());
                  const priorEnr=priorRec?(withUmbrellaActuals(priorRec).act_enrollment||0):0;
                  const baseline=parseInt(p.goal_baseline)||0;
                  const curEnr=withUmbrellaActuals(p).act_enrollment||0;
                  const targetEnr=growthTarget(baseline,gcfg);
                  const growthPct=baseline>0&&curEnr>0?(curEnr/baseline-1):null;
                  const growthMet=baseline>0&&curEnr>=targetEnr;
                  return (
                    <div className="rounded border p-3" style={{borderColor:p.goal_type?"rgba(132,189,0,0.5)":"#E2E8F0",background:p.goal_type?"#F7FBEE":"#fff"}}>
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input type="checkbox" checked={!!p.goal_type} onChange={e=>{ if(e.target.checked){ setField("goal_type")(priorRec?"growth":"new"); if(priorRec&&!(parseInt(p.goal_baseline)>0)) setField("goal_baseline")(priorEnr||""); } else { setField("goal_type")(null); } }} className="mt-0.5 shrink-0"/>
                        <div>
                          <div className="text-sm font-semibold text-slate-800">Counts toward my growth goal for FY {p.year}</div>
                          <div className="text-xs text-slate-600 mt-0.5">Each year every program staff member is expected to do at least {gcfg.growthGoalPoints} of these: launch a new program that runs, or grow one of your current programs past its growth bar ({growthBarSummary(gcfg)}).  Any mix of the two works.  Tick this on the programs that are part of it.</div>
                        </div>
                      </label>
                      {p.goal_type&&(
                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">This program is</label>
                            <select value={p.goal_type} onChange={e=>setField("goal_type")(e.target.value)} className="mt-1 w-full rounded border border-slate-200 px-3 py-2 text-sm bg-white">
                              <option value="new">New this year</option>
                              <option value="growth">One I am growing</option>
                            </select>
                            {p.goal_type==="new"&&<div className="text-xs text-slate-500 mt-1">{curEnr>0?`Has run: ${curEnr} enrolled.  This one counts.`:"Counts once it has run and actual enrollment is entered."}</div>}
                          </div>
                          {p.goal_type==="growth"&&(<>
                            <div>
                              <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Last year's enrollment (baseline)</label>
                              <input type="number" min="0" value={p.goal_baseline??""} onChange={e=>setField("goal_baseline")(e.target.value===""?null:parseInt(e.target.value)||0)} className="mt-1 w-full rounded border border-slate-200 px-3 py-2 text-sm bg-white" placeholder={priorEnr>0?String(priorEnr):"enter last year's number"}/>
                              <div className="text-xs text-slate-500 mt-1">{priorRec?`FY ${prior} record shows ${priorEnr}.`:`No FY ${prior} record found; type last year's enrollment.`}</div>
                            </div>
                            <div>
                              <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Where it stands</label>
                              <div className="mt-1 rounded px-3 py-2 text-sm" style={{background:"#fff",border:"1px solid #E2E8F0"}}>
                                {baseline>0?<>
                                  <div>Target: <b>{targetEnr}</b> (+{targetEnr-baseline}: {growthRuleText(baseline,gcfg)})</div>
                                  <div>Now: <b>{curEnr||0}</b>{growthPct!=null&&<span style={{color:growthMet?"#4A6B00":"#8A5E00"}}> ({growthPct>=0?"+":""}{Math.round(growthPct*100)}%, {curEnr-baseline>=0?"+":""}{curEnr-baseline})</span>}</div>
                                  <div className="text-xs mt-0.5" style={{color:growthMet?"#4A6B00":"#8A7A6A"}}>{growthMet?"✓ Met.  This one counts.":curEnr>0?`${Math.max(0,targetEnr-curEnr)} more to reach it.`:"Updates from actual enrollment."}</div>
                                </>:<span className="text-slate-500 text-xs">Enter the baseline first.</span>}
                              </div>
                            </div>
                          </>)}
                          <div className={p.goal_type==="growth"?"sm:col-span-3":"sm:col-span-2"}>
                            <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">What you are doing (optional)</label>
                            <input type="text" value={p.goal_note||""} onChange={e=>setField("goal_note")(e.target.value)} className="mt-1 w-full rounded border border-slate-200 px-3 py-2 text-sm bg-white" placeholder="e.g. added a second section, new marketing push, moved to Saturday mornings"/>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
          {sec==="budgeted"&&(
            <div>
              <div className="mb-5 p-3 bg-blue-50 border border-blue-100 rounded-lg flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-blue-600 uppercase tracking-widest">Budgeted</div>
                  <div className="text-xs text-blue-400 mt-0.5">What you think this program will do. You can update these at any time.</div>
                </div>
                {(p.ant_enrollment>0||p.ant_revenue>0||p.ant_capacity>0)&&(
                  <div className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold" style={{background:"#EEF5E0",color:"#4A6B00"}}>
                    <span>✓</span><span>Budgeted</span>
                  </div>
                )}
              </div>
              <CostPanel px="ant_" p={p} set={k=>v=>{setField(k)(v);}} isManager={isManager}/>
              
              {(p.ant_enrollment>0||p.ant_revenue>0||p.ant_capacity>0)&&!hasActuals&&(
                <div className="mt-5 p-4 rounded border-2 border-dashed text-center" style={{borderColor:"rgba(0,169,206,0.3)",background:"#F0F9FB"}}>
                  <div className="text-sm font-bold mb-1" style={{color:"#8A5E00"}}>✓ Budgeted complete — you're done for now</div>
                  <div className="text-xs" style={{color:"#D4850A"}}>Come back after the season runs to enter actuals on the Actuals tab. That's when the cost recovery and fee gap analysis will appear.</div>
                </div>
              )}
            </div>
          )}
          {sec==="actuals"&&(
            <div>
              <div className="mb-5 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-widest">Actuals</div>
                <div className="text-xs text-slate-700 mt-0.5">Update these as the program runs or after it concludes.</div>
              </div>
              <CostPanel px="act_" p={p} set={k=>v=>{setField(k)(v);}} isManager={isManager}/>
              <div className="mt-6 pt-5 border-t border-slate-100">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-widest mb-3">Post-Program Observations</div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Inp label="Participation Trend" value={p.trend||"New"} onChange={setField("trend")} options={TRENDS}/>
                  <div className="sm:col-span-3 mt-2">
                    {!(p._showNps||p.nps||p.nps_promoters>0||p.nps_passives>0||p.nps_detractors>0)?(
                      <button type="button" onClick={()=>setField("_showNps")(true)} className="text-xs font-bold" style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer"}}>+ Add survey results (NPS) — optional</button>
                    ):(<>
                    <div className="text-xs font-bold text-slate-700 uppercase tracking-widest mb-3">NPS — Net Promoter Score <span className="font-normal normal-case text-slate-500">(optional)</span></div>
                    {isManager?(
                      <div className="space-y-4">
                        {/* Toggle */}
                        <div className="flex gap-2">
                          {["manual","upload"].map(mode=>(
                            <button key={mode} onClick={()=>setField("_npsMode")(mode)}
                              className="text-xs px-3 py-1.5 rounded-lg border font-semibold transition"
                              style={(p._npsMode||"manual")===mode
                                ?{background:"#00A9CE",color:"#fff",borderColor:"#00A9CE"}
                                :{background:"#f8fafc",color:"#475569",borderColor:"#e2e8f0"}}>
                              {mode==="manual"?"✏ Enter manually":"📊 Upload CSV"}
                            </button>
                          ))}
                        </div>
                        {(p._npsMode||"manual")==="manual"?(
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                              <Inp label="NPS Score (-100 to 100)" type="number" value={p.nps||""} onChange={setField("nps")} min={-100} max={100} hint="Calculated or estimated"/>
                              <Inp label="Promoters (9–10)" type="number" value={p.nps_promoters||""} onChange={setField("nps_promoters")} min={0} hint="Optional"/>
                              <Inp label="Passives (7–8)" type="number" value={p.nps_passives||""} onChange={setField("nps_passives")} min={0} hint="Optional"/>
                              <Inp label="Detractors (0–6)" type="number" value={p.nps_detractors||""} onChange={setField("nps_detractors")} min={0} hint="Optional"/>
                            </div>
                            {p.nps_promoters>0||p.nps_passives>0||p.nps_detractors>0?(
                              <div className="text-xs text-slate-700 p-3 rounded-lg bg-slate-50 border border-slate-100">
                                {(()=>{
                                  const total=(parseInt(p.nps_promoters)||0)+(parseInt(p.nps_passives)||0)+(parseInt(p.nps_detractors)||0);
                                  const calc=total>0?Math.round(((parseInt(p.nps_promoters)||0)-(parseInt(p.nps_detractors)||0))/total*100):null;
                                  return calc!=null?(<span>Calculated NPS from breakdown: <strong className="font-medium" style={{color:"#5C462B"}}>{calc}</strong> · {total} total responses</span>):null;
                                })()}
                              </div>
                            ):null}
                          </div>
                        ):(
                          <NPSUploader
                            programId={p.id||"new"}
                            programName={p.name}
                            currentNPS={p.nps||0}
                            currentTotal={p.nps_total||0}
                            onSave={(nps,promoters,passives,detractors,total)=>{
                              setField("nps")(nps);
                              setField("nps_promoters")(promoters);
                              setField("nps_passives")(passives);
                              setField("nps_detractors")(detractors);
                              setField("nps_total")(total);
                            }}
                            onClear={()=>{
                              setField("nps")(0);
                              setField("nps_promoters")(0);
                              setField("nps_passives")(0);
                              setField("nps_detractors")(0);
                              setField("nps_total")(0);
                            }}
                          />
                        )}
                      </div>
                    ):(
                      /* Staff: manual entry only */
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <Inp label="NPS Score (-100 to 100)" type="number" value={p.nps||""} onChange={setField("nps")} min={-100} max={100} hint="From your survey results"/>
                          <Inp label="Promoters (9–10)" type="number" value={p.nps_promoters||""} onChange={setField("nps_promoters")} min={0} hint="Optional"/>
                          <Inp label="Passives (7–8)" type="number" value={p.nps_passives||""} onChange={setField("nps_passives")} min={0} hint="Optional"/>
                          <Inp label="Detractors (0–6)" type="number" value={p.nps_detractors||""} onChange={setField("nps_detractors")} min={0} hint="Optional"/>
                        </div>
                        {(p.nps_promoters>0||p.nps_passives>0||p.nps_detractors>0)&&(()=>{
                          const total=(parseInt(p.nps_promoters)||0)+(parseInt(p.nps_passives)||0)+(parseInt(p.nps_detractors)||0);
                          const calc=total>0?Math.round(((parseInt(p.nps_promoters)||0)-(parseInt(p.nps_detractors)||0))/total*100):null;
                          return calc!=null?(<div className="text-xs text-slate-700 p-3 rounded-lg bg-slate-50 border border-slate-100">Calculated NPS from breakdown: <strong className="font-medium" style={{color:"#5C462B"}}>{calc}</strong> · {total} total responses</div>):null;
                        })()}
                        <p className="text-xs text-slate-700">Enter the NPS score from your survey results. The score ranges from −100 to +100 — positive is good, 50+ is excellent.</p>
                      </div>
                    )}
                    </>)}
                  </div>
                  <Inp label="Waitlist" type="number" value={p.waitlist!=null?p.waitlist:""} onChange={v=>setField("waitlist")(v===""?null:Math.max(0,parseInt(v)||0))} min={0} hint="Enter 0 to confirm no waitlist, or leave blank if unknown"/>
                </div>
              </div>
              
              {p.is_umbrella&&(
                <SubProgramTracker
                  programs={Array.isArray(p.sub_programs)?p.sub_programs:[]}
                  onChange={v=>setField("sub_programs")(v)}
                  umbrellaRevenue={p.act_revenue||p.ant_revenue||0}
                  umbrellaCost={calcCR(p,"act_").total||calcCR(p,"ant_").total||0}/>
              )}
            </div>
          )}
          {sec==="summary"&&(
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div><div className="text-xs text-slate-700">Actual Fill Rate</div><div className="text-xl font-bold text-slate-800">{pct(k.fillRate)}</div></div>
                <div><div className="text-xs text-slate-700">Actual Cost Recovery</div><div className="text-xl font-bold text-slate-800">{pct(k.costRecovery)}</div></div>
                <div><div className="text-xs text-slate-700">Net Profit/(Loss)</div><div className={`text-xl font-bold ${k.profitLoss>=0?"text-green-700":"text-red-600"}`}>{dollar(k.profitLoss)}</div></div>
                <div><div className="text-xs text-slate-700">Status</div><div className="mt-1"><Badge status={k.status}/></div></div>
              </div>
              {isManager&&getFyConfig(p.year).compareEnabled&&hasActuals&&(()=>{
                const cur=calcCR(p,"act_"), prop=calcCR(p,"act_","proposed");
                return (
                  <div className="rounded px-4 py-2.5 text-xs flex flex-wrap gap-x-4 gap-y-1 items-center" style={{background:"#FBF4E6",border:"1px solid rgba(138,94,0,0.2)",color:"#6B5744"}}>
                    <span className="font-bold" style={{color:"#8A5E00"}}>Proposed method (preview):</span>
                    <span>total cost {dollar(Math.round(prop.total))} vs {dollar(Math.round(cur.total))} today</span>
                    <span>CR <b>{pct(prop.crPct)}</b> vs {pct(cur.crPct)} today</span>
                    <span className="text-slate-500">Managers only.  Nothing else in the app uses it yet.</span>
                  </div>
                );
              })()}
              {/* Read-only CR status for all users on Summary tab */}
              {svcTarget&&(hasActuals||p.fee>0)&&(()=>{
                const onTarget=svcTarget.onTarget;
                const exceedsTarget=svcTarget.expectSubsidy&&k.costRecovery>svcTarget.max+0.01;
                const bannerClass=onTarget?"bg-green-50 border-green-200":exceedsTarget?"border-teal-200":"border-amber-200";
                const textColor=onTarget?"#4A6B00":exceedsTarget?"#0d9488":"#8A5E00";
                return(
                  <div className={`rounded px-4 py-3 flex items-center gap-3 border text-sm ${bannerClass}`} style={exceedsTarget?{background:"#f0fdfa"}:{}}>
                    <span className="text-lg">{onTarget||exceedsTarget?"✓":"⚠"}</span>
                    <div className="flex-1">
                      <span className="font-semibold" style={{color:textColor}}>{p.service_category} target: {svcTarget.label}</span>
                      <span className="ml-2 text-xs opacity-75" style={{color:textColor}}>Actual: {pct(k.costRecovery)}</span>
                      {exceedsTarget&&<span className="ml-2 text-xs font-medium" style={{color:"#0d9488"}}>— Exceeds target</span>}
                      {!onTarget&&!exceedsTarget&&<span className="ml-2 text-xs font-medium" style={{color:"#8A5E00"}}>— {isManager?"See Pricing tab for fee analysis":"Below target"}</span>}
                    </div>
                    {p.fee>0&&<div className="text-right"><div className="text-xs text-slate-700">Current fee</div><div className="font-bold text-slate-800">{dollar(p.fee)}/person</div></div>}
                  </div>
                );
              })()}
              <div className="border-t border-slate-100 pt-4 space-y-4">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-widest mb-1">Variance vs Budget</div>
                <PBar label="Enrollment"        actual={p.act_enrollment||0} budget={p.ant_enrollment||0} ff={v=>v.toString()}/>
                <PBar label="Revenue"           actual={k.revenue}           budget={k.antRevenue}        ff={v=>dollar(v)}/>
                <PBar label="Total Cost"        actual={k.totalCost}         budget={k.antTotal}          ff={v=>dollar(v)} inv/>
                <PBar label="Cost Recovery"     actual={k.costRecovery*100}  budget={k.antCR*100}         ff={v=>`${v.toFixed(1)}%`}/>
                <PBar label="Net Profit/(Loss)" actual={k.profitLoss}        budget={k.antProfit}         ff={v=>dollar(v)}/>
              </div>
              <div className="border-t border-slate-100 pt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                {[["Enrollment",vNum(k.varEnr),vc(k.varEnr)],["Revenue",vDollar(k.varRev),vc(k.varRev)],
                  ["Total Cost",vDollar(k.varCost),vc(k.varCost,true)],["Fill Rate",vPct(k.varFill),vc(k.varFill)],
                  ["Cost Recovery",vPct(k.varCR),vc(k.varCR)],["Net Profit/(Loss)",vDollar(k.varProfit),vc(k.varProfit)]].map(([l,v,c])=>(
                  <div key={l}><div className="text-xs text-slate-700">{l}</div><div className={`text-base font-bold ${c}`}>{v}</div></div>
                ))}
              </div>
            </div>
          )}
          {sec==="pricing"&&isManager&&(()=>{
            // Pricing runs off ONE coherent basis: actuals when the program has run
            // (enrollment and cost both entered), otherwise the budget.  Never mix actual
            // cost with budgeted enrollment — that was producing fees that did not match
            // the Fee Report.  Umbrella sessions roll up automatically via calcCR.
            const actCR=calcCR(p,"act_");
            const antCR=calcCR(p,"ant_");
            const usingActuals=actCR.enrollment>0&&actCR.total>0;
            const basisCR=usingActuals?actCR:antCR;
            const basisLabel=usingActuals?"actuals":"budget";
            const enrollment=basisCR.enrollment||0;
            const basisCost=basisCR.total;
            const basisRevenue=basisCR.revenue;
            const basisCRPct=basisCR.crPct;
            const feeTarget=getCRTarget(p);   // same table the Fee Report uses
            const targetRev=svcTarget?basisCost*svcTarget.min:0;
            const gap=targetRev-basisRevenue;
            // Use the editable fee fields directly; fall back to computed revenue/enrollment
            const currentFeeID=p.fee>0?p.fee:(enrollment>0?basisRevenue/enrollment:null);
            const currentFeeImplied=!(p.fee>0)&&currentFeeID!=null;
            const currentFee=currentFeeID; // gap analysis always runs off in-district fee
            const breakEvenRev=basisCost;
            const breakEvenFee=enrollment>0&&breakEvenRev>0?breakEvenRev/enrollment:null;
            // Suggested fee — identical rule and numbers to the Manager Fee Report
            const feePolicy=(c=>({years:c.feePhaseYears,stepCap:c.feeStepCap}))(getFyConfig(p.year));
            const pricingSrc=withUmbrellaActuals(p);
            const pricingCap=parseInt(usingActuals?pricingSrc.act_capacity:pricingSrc.ant_capacity)||0;
            const pricingFill=pricingCap>0&&enrollment>0?enrollment/pricingCap:null;
            const sugCalc=enrollment>0&&basisCost>0?calcSuggestedFee(basisCRPct,feeTarget,basisCR,p.fee>0?p.fee:0,feePolicy,{fill:pricingFill,waitlist:parseInt(pricingSrc.waitlist)||0}):{fee:null,reason:"no-target"};
            const sugFee=sugCalc.fee;
            const feeGap=sugFee!=null&&currentFee!=null?sugFee-currentFee:null;
            const onTarget=svcTarget?(svcTarget.expectSubsidy?basisCRPct<=svcTarget.max+0.01:basisCRPct>=svcTarget.min):true;
            const oodBelowID=p.fee_ood>0&&p.fee>0&&p.fee_ood<p.fee;
            const showGapFields=svcTarget&&!onTarget&&gap>0;
            // Fee path: grow expenses 3%/yr, set the revenue goal at the target floor of the
            // final year's cost, spread the fee change evenly over the phase in period, and
            // never step more than the annual cap.  If the cap cannot get there in time the
            // program is flagged for sunset review.
            const EXP_GROWTH=0.03;
            const PATH_YEARS=feePolicy.years||5;
            const PATH_CAP=feePolicy.stepCap||0;
            const threeYear=(()=>{
              if(!feeTarget||feeTarget.expectSubsidy||enrollment<=0||basisCost<=0||currentFee==null||currentFee<=0) return null;
              const N=PATH_YEARS;
              const cost3=basisCost*Math.pow(1+EXP_GROWTH,N);
              const goalRev=feeTarget.lo*cost3;
              const ceilRev=feeTarget.hi>0?feeTarget.hi*cost3:null;
              const curRev=basisRevenue>0?basisRevenue:currentFee*enrollment;
              let needPct=goalRev/curRev-1;          // total revenue change needed over the period
              let mode="to-floor";
              if(needPct<=0){                          // already at or above the floor of final year cost
                needPct=Math.pow(1+EXP_GROWTH,N)-1;
                if(ceilRev!=null) needPct=Math.min(needPct,Math.max(0,ceilRev/curRev-1));
                mode="inflation";
              }
              let perYear=Math.pow(1+needPct,1/N)-1;
              let yearsNeeded=N, capped=false;
              if(PATH_CAP>0&&perYear>PATH_CAP){
                capped=true; perYear=PATH_CAP;
                yearsNeeded=Math.ceil(Math.log(1+needPct)/Math.log(1+PATH_CAP));
                if(yearsNeeded>N) mode="sunset";
              }
              const fees=Array.from({length:N},(_,i)=>currentFee*Math.pow(1+perYear,i+1));
              return {cost3,goalRev,curRev,needPct,perYear,fees,mode,N,capped,yearsNeeded};
            })();

            // Live calculations from entered values
            const targetFeeEntered=parseFloat(p.pricing_target_fee)||0;
            const subsidyEntered=parseFloat(p.pricing_subsidy_amount)||0;

            // How much of the gap does each close?
            const gapClosedByFee=targetFeeEntered>0&&enrollment>0
              ?Math.max(0,Math.min((targetFeeEntered-(currentFee||0))*enrollment,Math.max(gap,0)))
              :0;
            const gapClosedBySubsidy=subsidyEntered>0?Math.min(subsidyEntered,Math.max(gap-gapClosedByFee,0)):0;
            const unresolvedGap=Math.max(0,gap-gapClosedByFee-gapClosedBySubsidy);

            // Live projected CR from current in-district fee * enrollment
            const projRevID=(p.fee||0)*enrollment;
            const projCRID=basisCost>0?projRevID/basisCost:null;
            const projRevOOD=(p.fee_ood||0)*enrollment;
            const projCROOD=basisCost>0?projRevOOD/basisCost:null;

            return(
              <div className="space-y-5">
                <div>
                  <h3 className="font-bold text-slate-800 text-sm mb-1">Pricing Analysis</h3>
                  <p className="text-xs text-slate-700">Set current fees, review the cost recovery gap, and document intentional pricing decisions.  Change either fee and the calculations update automatically.</p>
                </div>

                {/* Which numbers this tab is using */}
                {enrollment>0&&basisCost>0?(
                  <div className="rounded px-4 py-2.5 text-xs flex flex-wrap gap-x-4 gap-y-1 items-center" style={{background:usingActuals?"#EEF5E0":"#FEF4DC",border:`1px solid ${usingActuals?"#C0DD97":"rgba(138,94,0,0.25)"}`,color:usingActuals?"#4A6B00":"#8A5E00"}}>
                    <span className="font-bold">Based on {basisLabel}:</span>
                    <span>{enrollment} enrolled</span>
                    <span>revenue {dollar(Math.round(basisRevenue))}</span>
                    <span>total cost {dollar(Math.round(basisCost))}</span>
                    <span>CR {pct(basisCRPct)}</span>
                    {basisCR.capital>0&&!basisCR.capitalInTotal&&<span>· with capital charge {dollar(Math.round(basisCR.totalWithCapital))}, CR {pct(basisCR.crPctWithCapital)}</span>}
                    {basisCR.capital>0&&basisCR.capitalInTotal&&<span>· includes {dollar(Math.round(basisCR.capital))} infrastructure reinvestment</span>}
                    {getFyConfig(p.year).compareEnabled&&(()=>{const pr=calcCR(p,usingActuals?"act_":"ant_","proposed");return <span style={{color:"#8A5E00"}}>· proposed method: cost {dollar(Math.round(pr.total))}, CR {pct(pr.crPct)}</span>;})()}
                    {currentFeeImplied&&<span>· no fee entered, using revenue ÷ enrollment ({dollar(currentFee)}) as the current fee</span>}
                    {!usingActuals&&<span className="font-semibold">· enter actual enrollment and costs on the Actuals tab for a real read</span>}
                  </div>
                ):(
                  <div className="rounded px-4 py-2.5 text-xs" style={{background:"#FEF4DC",border:"1px solid rgba(138,94,0,0.25)",color:"#8A5E00"}}>
                    No enrollment and cost data yet on either the Budgeted or Actuals tab, so there is nothing to price against.
                  </div>
                )}

                {/* Current fees — in-district and out-of-district side by side */}
                <div className="p-4 bg-slate-50 rounded border border-slate-100">
                  <div className="text-xs font-bold text-slate-700 uppercase tracking-widest mb-3">Current Fees</div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {/* In-district */}
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-slate-600 uppercase tracking-wide">In-District</div>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-700">$</span>
                        <input type="number" value={p.fee||""} onChange={e=>setField("fee")(parseFloat(e.target.value)||0)}
                          className="w-28 rounded border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:border-blue-400 bg-white"
                          placeholder="0" min={0} style={{MozAppearance:"textfield"}}/>
                        <select value={p.fee_basis||"per participant"} onChange={e=>setField("fee_basis")(e.target.value)} className="text-xs rounded border border-slate-200 px-2 py-2 bg-white text-slate-700" title="What one fee buys">
                          {FEE_BASES.map(b=><option key={b} value={b}>{b}</option>)}
                        </select>
                      </div>
                      {p.fee>0&&p.fee%(DISTRICT_CONFIG.feeStep||1)!==0&&<div className="text-xs" style={{color:"#8A5E00"}}>Resident fees end in 0 or 5 in the registration software; {dollar(toPricePoint(p.fee))} is the next price point.</div>}
                      {p.fee>0&&enrollment>0&&projCRID!=null&&(
                        <div className="text-xs text-slate-500">Projected CR at this fee: <span className="font-semibold text-slate-700">{pct(projCRID)}</span></div>
                      )}
                    </div>
                    {/* Out-of-district */}
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Out-of-District</div>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-700">$</span>
                        <input type="number" value={p.fee_ood||""} onChange={e=>setField("fee_ood")(parseFloat(e.target.value)||null)}
                          className="w-28 rounded border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:border-blue-400 bg-white"
                          placeholder={p.fee>0?String(oodFeeFor(p.fee,p.area)):"0"} min={0} style={{MozAppearance:"textfield"}}/>
                        <span className="text-xs text-slate-700">{p.fee_basis||"per participant"}</span>
                        {p.fee>0&&(!(p.fee_ood>0)||p.fee_ood!==oodFeeFor(p.fee,p.area))&&(
                          <button type="button" onClick={()=>setField("fee_ood")(oodFeeFor(p.fee,p.area))} className="text-xs font-bold px-2 py-1 rounded" style={{background:"#E6F6FB",color:"#007A99",border:"none",cursor:"pointer"}} title={p.area==="Rentals"?`Rentals: resident × ${DISTRICT_CONFIG.rentalOodRatio}`:`Resident × ${DISTRICT_CONFIG.oodRatio}, at most $${DISTRICT_CONFIG.oodMaxPremium} more`}>District rule: {dollar(oodFeeFor(p.fee,p.area))}</button>
                        )}
                      </div>
                      {p.fee_ood>0&&enrollment>0&&projCROOD!=null&&(
                        <div className="text-xs text-slate-500">Projected CR at this fee: <span className="font-semibold text-slate-700">{pct(projCROOD)}</span></div>
                      )}
                      {p.fee_ood>0&&p.fee>0&&!oodBelowID&&(
                        <div className="text-xs text-slate-500">OOD premium: <span className="font-semibold text-slate-700">+{dollar(p.fee_ood-p.fee)} ({(((p.fee_ood-p.fee)/p.fee)*100).toFixed(0)}%)</span></div>
                      )}
                      {oodBelowID&&(
                        <div className="text-xs font-semibold" style={{color:"#E35205"}}>⚠ OOD fee is lower than in-district — check this</div>
                      )}
                    </div>
                  </div>
                  {breakEvenFee!=null&&enrollment>0&&(
                    <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap gap-4 text-xs text-slate-600">
                      <span>Break-even fee (100% CR): <span className="font-semibold text-slate-800">{dollar(Math.ceil(breakEvenFee))}/person</span></span>
                      {sugFee!=null&&Math.ceil(sugFee)!==Math.ceil(breakEvenFee)&&(
                        <span>Target-minimum fee ({svcTarget?.label}): <span className="font-semibold text-slate-800">{dollar(Math.ceil(sugFee))}/person</span></span>
                      )}
                    </div>
                  )}
                </div>

                {/* CR gap summary */}
                {svcTarget&&(enrollment>0&&basisCost>0||p.fee>0)&&(()=>{
                  const exceedsTarget=svcTarget.expectSubsidy&&basisCRPct>svcTarget.max+0.01;
                  const borderColor=onTarget?"#C0DD97":exceedsTarget?"#99f6e4":"#FAD679";
                  const bgColor=onTarget?"#EEF5E0":exceedsTarget?"#f0fdfa":"#FFFBF0";
                  const textColor=onTarget?"#4A6B00":exceedsTarget?"#0d9488":"#8A5E00";
                  return(
                  <div className={`rounded border overflow-hidden`} style={{borderColor}}>
                    <div className="px-4 py-3 flex items-center gap-2" style={{background:bgColor}}>
                      <span className="text-base">{onTarget||exceedsTarget?"✓":"⚠"}</span>
                      <span className="font-semibold text-sm" style={{color:textColor}}>
                        {p.service_category} target: {svcTarget.label}
                      </span>
                      <span className="text-xs opacity-75 ml-1" style={{color:textColor}}>
                        {usingActuals?"Actual":"Budgeted"}: {pct(basisCRPct)}
                      </span>
                      {exceedsTarget&&<span className="text-xs font-semibold ml-1" style={{color:"#0d9488"}}>— Exceeds target</span>}
                    </div>
                    {!onTarget&&gap>0&&(
                      <div className="px-4 py-3 grid grid-cols-3 gap-4 border-t" style={{borderColor:"#FAD679",background:"#fefce8"}}>
                        <div>
                          <div className="text-xs font-bold font-semibold mb-0.5">Revenue Gap</div>
                          <div className="text-lg font-bold text-amber-800">{dollar(Math.ceil(gap))}</div>
                          <div className="text-xs ">to reach {svcTarget.label}</div>
                        </div>
                        {feeGap!=null&&(
                          <div>
                            <div className="text-xs font-bold font-semibold mb-0.5">Fee Increase Needed</div>
                            <div className="text-lg font-bold text-amber-800">+{dollar(Math.ceil(feeGap))}/person</div>
                            <div className="text-xs ">based on {enrollment} enrolled</div>
                          </div>
                        )}
                        {sugFee!=null&&(
                          <div>
                            <div className="text-xs font-bold font-semibold mb-0.5">Suggested Fee</div>
                            <div className="text-lg font-bold text-amber-800">{dollar(Math.ceil(sugFee))}/person</div>
                            <div className="text-xs ">vs current {dollar(Math.round(currentFee||0))}/person · same rule as the Master Fee Report</div>
                          </div>
                        )}
                      </div>
                    )}
                    {p.fee_next!=null&&p.fee_next!==""&&(
                      <div className="px-4 py-2 text-xs border-t flex items-center gap-2 flex-wrap" style={{borderColor:"#D6E8B0",background:"#F7FBEE",color:"#4A6B00"}}>
                        <span className="font-bold">Decided for FY {nextFY(toFY(p.year))}:</span> {dollar(parseFloat(p.fee_next))}{p.fee_next_nonres?` / ${dollar(parseFloat(p.fee_next_nonres))} out of district`:""}{p.fee_contractual?" · contractual":""}{p.fee_note?` · "${p.fee_note}"`:""}
                        <span style={{color:"#8A7A6A"}}>(set on the Master Fee Report; it becomes the fee when this program is copied to that year)</span>
                      </div>
                    )}
                    {!onTarget&&gap>0&&sugFee!=null&&(
                      <div className="px-4 py-2 text-xs border-t" style={{borderColor:"#FAD679",background:"#fffdf5",color:"#6B5744"}}>
                        How it is figured: {pct(svcTarget.min)} floor × {dollar(Math.round(basisCost))} total cost ÷ {enrollment} enrolled = {dollar(Math.ceil(sugFee))}.  Assumes enrollment holds and all revenue comes from fees.
                      </div>
                    )}
                  </div>
                );})()}

                {/* Three year fee path — the 110% method */}
                {threeYear&&(
                  <div className="rounded border border-slate-200 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between" style={{background:"#F5F3EE"}}>
                      <div>
                        <div className="text-xs font-bold text-slate-800 uppercase tracking-widest">{threeYear.N} Year Fee Path</div>
                        <div className="text-xs text-slate-700 mt-0.5">
                          {threeYear.mode==="to-floor"
                            ?(threeYear.capped?`Reaches the target floor in ${threeYear.yearsNeeded} years at the ${Math.round(PATH_CAP*100)}% annual cap.`:`Moves the fee to the target floor in ${threeYear.N} equal steps so the increase is manageable for participants.`)
                            :threeYear.mode==="sunset"
                            ?`Even at the ${Math.round(PATH_CAP*100)}% annual cap this program cannot reach its target floor within ${threeYear.N} years (it would take ${threeYear.yearsNeeded}).  Pricing alone will not fix it: run the four test review and decide whether to redesign, partner, cut cost, or sunset.`
                            :"Already at or above the target floor.  Keeps pace with 3% cost growth so the program does not slide below it."}
                        </div>
                      </div>
                      <span className="text-xs font-bold px-2 py-1 rounded shrink-0" style={{background:threeYear.mode==="sunset"?"#FDECEA":"#E6F6FB",color:threeYear.mode==="sunset"?"#B42318":"#007A99"}}>{threeYear.mode==="sunset"?"Sunset review":"110% method"}</span>
                    </div>
                    <div className="p-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-1 text-xs text-slate-700">
                        <div className="flex justify-between"><span>Current total cost ({basisLabel})</span><span className="font-mono font-semibold">{dollar(Math.round(basisCost))}</span></div>
                        <div className="flex justify-between"><span>Cost in {threeYear.N} years at 3%/yr growth</span><span className="font-mono font-semibold">{dollar(Math.round(threeYear.cost3))}</span></div>
                        <div className="flex justify-between"><span>Revenue goal ({pct(feeTarget.lo)} of year {threeYear.N} cost)</span><span className="font-mono font-semibold">{dollar(Math.round(threeYear.goalRev))}</span></div>
                        <div className="flex justify-between"><span>Current revenue</span><span className="font-mono font-semibold">{dollar(Math.round(threeYear.curRev))}</span></div>
                        <div className="flex justify-between border-t border-slate-100 pt-1 mt-1 font-bold text-slate-800"><span>Revenue needs to change</span><span className="font-mono">{threeYear.needPct>=0?"+":""}{(threeYear.needPct*100).toFixed(1)}% over {threeYear.N} years</span></div>
                        <div className="text-slate-500">Assumes enrollment stays at {enrollment}.  {threeYear.capped?`Steps are held to the ${Math.round(PATH_CAP*100)}% annual cap.`:`Fee changes are spread evenly: ${(threeYear.perYear*100).toFixed(1)}% per year.`}</div>
                      </div>
                      <div className="flex items-end justify-around gap-2 flex-wrap">
                        {[{label:"Now",fee:currentFee},...threeYear.fees.map((f,i)=>({label:`Year ${i+1}`,fee:f}))].map((st,i)=>(
                          <div key={st.label} className="text-center flex-1" style={{minWidth:56}}>
                            <div className="text-base font-black" style={{color:i===0?"#5C462B":i===threeYear.N?(threeYear.mode==="sunset"?"#B42318":"#007A99"):"#3d2b1a"}}>{dollar(Math.ceil(st.fee))}</div>
                            <div className="text-xs text-slate-600">{st.label}</div>
                            {i>0&&<div className="text-xs text-slate-400">+{dollar(Math.ceil(st.fee)-Math.ceil(i===1?currentFee:threeYear.fees[i-2]))}</div>}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="px-4 pb-3 text-xs text-slate-500">Year {threeYear.N} fee × {enrollment} enrolled = {dollar(Math.round(Math.ceil(threeYear.fees[threeYear.N-1])*enrollment))} revenue, against {dollar(Math.round(threeYear.cost3))} projected cost ({pct(Math.ceil(threeYear.fees[threeYear.N-1])*enrollment/threeYear.cost3)} CR).  Write the year 1 fee into Target fee below to document the decision.</div>
                  </div>
                )}

                {/* Manager pricing decision — always visible */}
                <div className="rounded border border-slate-200 overflow-hidden">
                  <div className="px-4 py-3 flex items-center justify-between border-b border-slate-100" style={{background:"#f0f4ff"}}>
                    <div>
                      <div className="text-xs font-bold text-slate-800 uppercase tracking-widest">Pricing Decision</div>
                      <div className="text-xs text-slate-700 mt-0.5">
                        {showGapFields?"Enter a target fee, an intentional subsidy amount, or both":"Document your fee decision and set a revisit date"}
                      </div>
                    </div>
                    <span className="text-xs font-bold px-2 py-1 rounded" style={{background:"#F5E6EF",color:"#3730a3"}}>Manager only</span>
                  </div>
                  <div className="p-4 space-y-4">

                    {/* Gap-specific fields — only shown when below target */}
                    {showGapFields&&(
                      <>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="p-4 rounded border border-slate-200 bg-slate-50 space-y-2">
                          <div className="text-xs font-bold text-slate-700 uppercase tracking-wide">Target fee</div>
                          <div className="text-xs text-slate-700">What we'll realistically charge</div>
                          <div className="flex items-center gap-2">
                            <span className="text-slate-700">$</span>
                            <input type="number" value={p.pricing_target_fee||""} onChange={e=>setField("pricing_target_fee")(parseFloat(e.target.value)||0)}
                              className="w-28 rounded border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:border-blue-400 bg-white"
                              placeholder={sugFee?Math.ceil(sugFee):"0"} min={0} style={{MozAppearance:"textfield"}}/>
                            <span className="text-xs text-slate-700">/person</span>
                          </div>
                          {targetFeeEntered>0&&currentFee!=null&&(
                            <div className="text-xs font-semibold" style={{color:targetFeeEntered>currentFee?"#84BD00":"#E35205"}}>
                              {targetFeeEntered>currentFee
                                ?`↑ +${dollar(targetFeeEntered-currentFee)} from current`
                                :`↓ ${dollar(currentFee-targetFeeEntered)} below current`}
                            </div>
                          )}
                          {targetFeeEntered>0&&enrollment>0&&(
                            <div className="text-xs text-slate-700">Closes {dollar(Math.min(gapClosedByFee,gap))} of the gap</div>
                          )}
                        </div>

                        <div className="p-4 rounded border border-slate-200 bg-slate-50 space-y-2">
                          <div className="text-xs font-bold text-slate-700 uppercase tracking-wide">Intentional subsidy</div>
                          <div className="text-xs text-slate-700">District investment beyond the fee</div>
                          <div className="flex items-center gap-2">
                            <span className="text-slate-700">$</span>
                            <input type="number" value={p.pricing_subsidy_amount||""} onChange={e=>setField("pricing_subsidy_amount")(parseFloat(e.target.value)||0)}
                              className="w-28 rounded border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:border-blue-400 bg-white"
                              placeholder="0" min={0} style={{MozAppearance:"textfield"}}/>
                          </div>
                          {subsidyEntered>0&&(
                            <div className="text-xs text-slate-700">Closes {dollar(Math.min(gapClosedBySubsidy,gap))} of the gap</div>
                          )}
                        </div>
                      </div>

                      {/* Live resolution summary */}
                      {(targetFeeEntered>0||subsidyEntered>0)&&(
                        <div className="rounded-lg border border-slate-200 p-3 space-y-2 bg-white">
                          {gapClosedByFee>0&&(
                            <div className="flex justify-between text-sm">
                              <span className="text-slate-700">Closed by fee increase</span>
                              <span className="font-semibold text-green-700">{dollar(Math.ceil(gapClosedByFee))}</span>
                            </div>
                          )}
                          {gapClosedBySubsidy>0&&(
                            <div className="flex justify-between text-sm">
                              <span className="text-slate-700">Intentional subsidy</span>
                              <span className="font-semibold" style={{color:"#3730a3"}}>{dollar(Math.ceil(gapClosedBySubsidy))}</span>
                            </div>
                          )}
                          <div className="flex justify-between text-sm border-t border-slate-100 pt-2">
                            <span className="font-semibold">Remaining unresolved gap</span>
                            <span className="font-bold" style={{color:unresolvedGap<=0?"#84BD00":"#E35205"}}>
                              {unresolvedGap<=0?"$0 — fully resolved":dollar(Math.ceil(unresolvedGap))}
                            </span>
                          </div>
                        </div>
                      )}
                      </>
                    )}

                      {/* Justification — always visible */}
                      <div>
                        <div className="text-xs font-semibold text-slate-700 uppercase tracking-wide mb-2">Justification</div>
                        <div className="flex gap-2 flex-wrap mb-3">
                          {["Community access / equity","New program — building enrollment","Board-directed mission program","Fee held — performing well","Contractual obligation","Other"].map(r=>(
                            <button key={r} onClick={()=>setField("pricing_rationale")(p.pricing_rationale===r?"":r)}
                              className="text-xs px-2.5 py-1 rounded-full border transition"
                              style={p.pricing_rationale===r
                                ?{background:"#F5E6EF",color:"#3730a3",borderColor:"#a5b4fc"}
                                :{background:"#f8fafc",color:"#64748b",borderColor:"#e2e8f0"}}>
                              {r}
                            </button>
                          ))}
                        </div>
                        <textarea value={p.pricing_notes||""} onChange={e=>setField("pricing_notes")(e.target.value)}
                          placeholder="Add context — this carries into the Program Review..."
                          className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 focus:outline-none focus:ring-2 focus:border-blue-400 resize-y"
                          style={{minHeight:"60px",fontFamily:"inherit"}}/>
                      </div>

                      {/* Revisit date — always visible */}
                      <div className="flex flex-wrap items-end gap-4 pt-2 border-t border-slate-100">
                        <div>
                          <div className="text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">Revisit date</div>
                          <input type="date" value={p.pricing_revisit_date||""} onChange={e=>setField("pricing_revisit_date")(e.target.value)}
                            className="rounded border border-slate-200 px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:border-blue-400 bg-white"/>
                        </div>
                        {p.pricing_revisit_date&&new Date(p.pricing_revisit_date)<new Date()&&(
                          <span className="text-xs font-bold px-2 py-1 rounded" style={{background:"#FEF3C7",color:"#92400E"}}>Past due — update this</span>
                        )}
                      </div>

                    </div>
                  </div>
              </div>
            );
          })()}
          {sec==="log"&&(
            <div className="space-y-4">
              <div className="text-xs text-slate-700 mb-2">Record decisions, fee changes, pivots, or anything worth remembering. Each entry is timestamped automatically.</div>
              {canEdit&&(
                <div className="flex gap-2">
                  <input className="flex-1 rounded border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300"
                    placeholder='e.g. "Dropped fee from $85 to $65 to boost enrollment"'
                    value={logEntry} onChange={e=>setLogEntry(e.target.value)}
                    onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addLogEntry();}}}/>
                  <button onClick={addLogEntry} disabled={!logEntry.trim()}
                    className="px-4 py-2 text-sm font-semibold text-white rounded disabled:opacity-40"
                    style={{backgroundColor:"#00A9CE"}}>Add</button>
                </div>
              )}
              {log.length===0?(
                <div className="text-center py-8 text-slate-400 text-sm">No entries yet. Add the first one above.</div>
              ):(
                <div className="space-y-2">
                  {log.map((entry,i)=>(
                    <div key={i} className="flex gap-3 p-3 bg-slate-50 rounded-lg border border-slate-100">
                      <div className="shrink-0 w-1.5 rounded-full bg-amber-400 mt-1" style={{minHeight:"1rem"}}/>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-slate-800">{entry.text}</div>
                        <div className="text-xs text-slate-700 mt-1">{entry.author} · {new Date(entry.date).toLocaleDateString()} {new Date(entry.date).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {isManager&&projectedWL>60&&(
        <div className="rounded-lg px-4 py-3 flex items-start gap-3 text-sm mb-2"
          style={{background:projectedWL>120?"#FDF0E6":"#FEF4DC",borderLeft:`3px solid ${projectedWL>120?"#E35205":"#F6AB00"}`}}>
          <span className="shrink-0 font-bold" style={{color:projectedWL>120?"#E35205":"#F6AB00"}}>⚠</span>
          <div>
            <div className="font-semibold" style={{color:projectedWL>120?"#E35205":"#8A5E00"}}>
              {p.staff_name||"This staff member"} would be at {projectedWL.toFixed(1)}% total workload allocation
              {projectedWL>75?" — significantly over allocated":" — above recommended 60% ceiling"}
            </div>
            <div className="text-xs mt-0.5" style={{color:projectedWL>120?"#C04400":"#a16207"}}>
              Other programs account for {staffTotalWL.toFixed(1)}% + this program adds {thisWL.toFixed(1)}%. The recommended ceiling is 60% to leave room for meetings, marketing, planning, and strategic work. Consider reducing the Workload % on this or related programs.
            </div>
          </div>
        </div>
      )}

      {canEdit&&(
        <div className="flex gap-3 justify-between">
          <div className="flex gap-2">
            {!isNew&&<button onClick={()=>setConfirm(true)} className="px-4 py-2 text-sm text-red-500 hover:text-red-700 font-medium">Delete</button>}
            {!isNew&&<button onClick={()=>setConfirmArchive(true)}
              className={`px-4 py-2 text-sm font-medium rounded border transition ${p.is_archived?"border-green-300 text-green-700 hover:bg-green-50":"border-slate-200 text-slate-700 hover:bg-gray-200"}`}>
              {p.is_archived?"Restore":"Archive"}
            </button>
            }
            {!isNew&&<button onClick={()=>onDuplicate(p)} className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded hover:bg-gray-200 font-medium">Duplicate</button>}
          </div>
          <div className="flex gap-3">
            <button onClick={handleBack} className="px-4 py-2 text-sm text-slate-700 border border-slate-200 rounded">Cancel</button>
            <div className="flex gap-2">
              {tabs.map(t=>t.id).indexOf(sec) < tabs.length-1 && (
                  <button onClick={()=>{
                      if(!p.name) return;
                      const tabIds = tabs.map(t=>t.id);
                      const next = tabIds[tabIds.indexOf(sec)+1];
                      if(!next) return;
                      saveLastUsed(staffName,{area:p.area,season:p.season,year:p.year,classification:p.classification,service_category:p.service_category,program_type:p.ant_program_type});
                      setDirty(false);
                      setSec(next);
                      if(onSaveAndStay && !isNew) onSaveAndStay(p);
                    }}
                    disabled={!p.name}
                    className="px-4 py-2 text-sm font-semibold border rounded disabled:opacity-40"
                    style={{color:"#00A9CE",borderColor:"#00A9CE",background:"#ffffff"}}>
                    Save & Next →
                  </button>
              )}
              <button onClick={handleSave} disabled={!p.name||saving}
                title="Save (Ctrl+S)"
                className="px-5 py-2 text-sm font-semibold text-white rounded disabled:opacity-40"
                style={{backgroundColor:"#00A9CE"}}>{saving?"Saving...":isNew?"Save Program":"Update Program"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Programs List ────────────────────────────────────────────────────────────
function ProgramsList({programs,isManager,staffName,onEdit,onAdd,onBulkDup,onDupSingle,onBulkArchive,onBulkDelete,filters,onFiltersChange,search,onSearchChange,showArchived,onShowArchivedChange}) {
  // Filters are lifted to App so they persist across program open/close
  // Fall back to local state if props not provided (backwards compat)
  const [localFilters,setLocalFilters] = useState({staff:new Set(),area:new Set(),season:new Set(),year:new Set()});
  const [localSearch,setLocalSearch]   = useState("");
  const [localShowArchived,setLocalShowArchived] = useState(false);
  const activeFilters     = filters     ?? localFilters;
  const setActiveFilters  = onFiltersChange ?? setLocalFilters;
  const activeSearch      = search      ?? localSearch;
  const setActiveSearch   = onSearchChange ?? setLocalSearch;
  const activeShowArchived= showArchived ?? localShowArchived;
  const setActiveShowArchived = onShowArchivedChange ?? setLocalShowArchived;
  const [plSort,setPlSort]   = useState("updated");
  const [selected,setSelected] = useState(new Set());
  const [umbrellaOnly,setUmbrellaOnly] = useState(false);
  const toggleSelect = id => setSelected(s=>{const n=new Set(s);n.has(id)?n.delete(id):n.add(id);return n;});
  const selectAll  = ids => setSelected(new Set(ids));
  const clearSelect = () => setSelected(new Set());
  function onFilterChange(key,val){setActiveFilters(f=>({...f,[key]:val}));}

  const allStaff   = [...new Set(programs.map(p=>p.staff_name).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const allAreas   = [...new Set(programs.map(p=>p.area))];
  const allYears   = [...YEARS];
  const allSeasons = [...SEASONS];

  const vis = programs
    .filter(p=>activeShowArchived ? (!!p.is_archived&&!p.is_deleted) : (!p.is_archived&&!p.is_deleted))
    .filter(p=>activeFilters.staff.size===0||activeFilters.staff.has(p.staff_name))
    .filter(p=>activeFilters.area.size===0||activeFilters.area.has(p.area))
    .filter(p=>activeFilters.year.size===0||activeFilters.year.has(toFY(p.year)))
    .filter(p=>activeFilters.season.size===0||activeFilters.season.has(p.season))
    .filter(p=>!activeSearch||p.name.toLowerCase().includes(activeSearch.toLowerCase()))
    .filter(p=>!umbrellaOnly||!!p.is_umbrella);
  const archivedCount = programs.filter(p=>p.is_archived&&!p.is_deleted&&(isManager||p.staff_name===staffName)&&(activeFilters.year.size===0||activeFilters.year.has(toFY(p.year)))).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="font-bold text-slate-800">{showArchived ? "Archived Programs" : "Active Programs"} ({vis.length})</h2>
        <div className="flex gap-2">
          {isManager&&(
            <button onClick={onBulkDup}
              className="text-xs font-semibold px-3 py-2 rounded border border-slate-200 text-slate-700 hover:bg-gray-200 transition">
              Bulk Season Rollover
            </button>
          )}
          <button onClick={()=>{setActiveShowArchived(s=>!s);clearSelect();}}
            className={`text-xs font-semibold px-3 py-2 rounded border transition ${showArchived?"text-white border-transparent":"border-slate-200 text-slate-700 hover:bg-gray-200"}`}
            style={activeShowArchived?{backgroundColor:"#64748b"}:{}}>
            📦 {activeShowArchived?"← Active Programs":`Archived (${archivedCount})`}
          </button>
          {!showArchived&&<button onClick={onAdd} className="text-xs font-bold px-3 py-2 rounded text-white" style={{backgroundColor:"#00A9CE"}}>+ Add Program</button>}
        </div>
      </div>
      <div className="space-y-2">
        <MultiFilter filters={activeFilters} onChange={onFilterChange}
          counts={{staff:allStaff,area:allAreas,season:allSeasons,year:allYears}}/>
        <div className="flex gap-2">
          <input className="flex-1 rounded border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:border-blue-400"
            placeholder="Search programs by name..." autoComplete="off" value={activeSearch} onChange={e=>setActiveSearch(e.target.value)}/>
          <button onClick={()=>setUmbrellaOnly(u=>!u)}
            className="text-xs font-semibold px-3 py-1.5 rounded border transition whitespace-nowrap shrink-0"
            style={umbrellaOnly?{background:"#00A9CE",color:"#fff",borderColor:"#00A9CE"}:{borderColor:"#e2e8f0",color:"#64748b"}}>
            ☂ Umbrella only
          </button>
        </div>
      </div>
      {selected.size>0&&(
        <div className="bg-white rounded-lg shadow-sm px-4 py-3 flex items-center gap-3 flex-wrap" style={{border:"2px solid #00A9CE"}}>
          <span className="text-sm font-semibold" style={{color:"#00A9CE"}}>{selected.size} selected</span>
          {!showArchived&&onBulkArchive&&(
            <button onClick={()=>{
              const ids=isManager?[...selected]:[...selected].filter(id=>vis.find(p=>p.id===id)?.staff_name===staffName);
              if(ids.length) onBulkArchive(ids,true); clearSelect();
            }} className="text-xs font-semibold px-3 py-1.5 rounded border transition" style={{borderColor:"#64748b",color:"#64748b"}}>
              Archive Selected
            </button>
          )}
          {showArchived&&onBulkArchive&&(
            <button onClick={()=>{
              const ids=isManager?[...selected]:[...selected].filter(id=>vis.find(p=>p.id===id)?.staff_name===staffName);
              if(ids.length) onBulkArchive(ids,false); clearSelect();
            }} className="text-xs font-semibold px-3 py-1.5 rounded border transition" style={{borderColor:"#84BD00",color:"#84BD00"}}>
              Restore Selected
            </button>
          )}
          {showArchived&&isManager&&onBulkDelete&&(
            <button onClick={()=>{if(window.confirm(`Permanently delete ${selected.size} program${selected.size!==1?"s":""}? This cannot be undone.`)){onBulkDelete([...selected]);clearSelect();}}}
              className="text-xs font-semibold px-3 py-1.5 rounded border transition" style={{borderColor:"#E35205",color:"#E35205"}}>
              Delete Selected
            </button>
          )}
          <button onClick={clearSelect} className="text-xs text-slate-500 hover:text-slate-700 ml-auto">✕ Clear</button>
        </div>
      )}
      {vis.length>0&&(
        <div className="flex items-center justify-between px-1 py-1">
          <div className="flex items-center gap-2">
            {(isManager||true)&&vis.length>0&&(
              selected.size===vis.length
                ? <button onClick={()=>clearSelect()} className="text-xs font-semibold px-2.5 py-1 rounded border transition" style={{borderColor:"#00A9CE",color:"#00A9CE",background:"rgba(0,169,206,0.05)"}}>
                    ✓ All {vis.length} selected — Deselect all
                  </button>
                : <button onClick={()=>setSelected(new Set(vis.map(p=>p.id)))} className="text-xs font-semibold px-2.5 py-1 rounded border transition" style={{borderColor:"#e2e8f0",color:"#64748b"}}>
                    Select all ({vis.length})
                  </button>
            )}
          </div>
          {selected.size>0&&<span className="text-xs text-slate-500">{selected.size} of {vis.length} selected</span>}
        </div>
      )}
      {vis.length===0 ? (
        <div className="bg-white rounded-lg shadow-sm p-12 text-center text-slate-700 text-sm">No programs found.</div>
      ) : (
        <div className="space-y-2">{vis.map(p=>{
          const k = calcKPIs(p);
          const lastUpdated = p.updated_at||p.created_at;
          const isSelected = selected.has(p.id);
          return (
            <div key={p.id}
              onClick={e=>{if(e.target.type==="checkbox") return; (isManager||p.staff_name===staffName)?onEdit(p):null;}}
              className={`bg-white rounded-lg shadow-sm px-4 py-3 flex items-center justify-between gap-4 transition ${isSelected?"ring-2 ring-teal-400":""} ${isManager||p.staff_name===staffName?"hover:shadow-md cursor-pointer":"cursor-default opacity-90"}`}>
              {(isManager||p.staff_name===staffName)&&(
                <input type="checkbox" checked={isSelected}
                  onClick={e=>e.stopPropagation()}
                  onChange={()=>toggleSelect(p.id)}
                  className="shrink-0 w-4 h-4 cursor-pointer accent-teal-500"/>
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="font-semibold text-slate-800 truncate">{p.name}</div>
                  {p.is_umbrella&&<span className="text-xs font-semibold px-1.5 py-0.5 rounded whitespace-nowrap" style={{background:"#E6F6FB",color:"#007A99"}}>Umbrella</span>}
                  {!k.hasActuals&&<span className="text-xs bg-amber-100  px-1.5 py-0.5 rounded font-medium whitespace-nowrap">No actuals</span>}
                  {p.notes&&<span className="text-slate-400 text-xs" title={p.notes}>●</span>}
                  {p.is_umbrella&&Array.isArray(p.sub_programs)&&p.sub_programs.length>0&&(()=>{
                    const stale=p.sub_programs.filter(s=>s.updatedAt&&((Date.now()-new Date(s.updatedAt).getTime())>90*24*60*60*1000));
                    const struggling=p.sub_programs.filter(s=>s.capacity>0&&Math.round((s.enrollment/s.capacity)*100)<60&&s.label);
                    return(<>
                      {struggling.length>0&&<span className="text-xs font-semibold px-1.5 py-0.5 rounded whitespace-nowrap" style={{background:"#FDF0E6",color:"#E35205"}}>⚠ {struggling.length} class{struggling.length!==1?"es":""} &lt;60%</span>}
                      {stale.length>0&&<span className="text-xs font-semibold px-1.5 py-0.5 rounded whitespace-nowrap" style={{background:"#f1f5f9",color:"#64748b"}}>🕐 stale data</span>}
                    </>);
                  })()}
                </div>
                <div className="text-xs text-slate-700">{p.area} - {p.season} FY {toFY(p.year)} - {p.staff_name}
                  {lastUpdated&&<span className="ml-2 text-slate-400">· Updated {new Date(lastUpdated).toLocaleDateString()}</span>}
                </div>
              </div>
              <div className="hidden sm:flex gap-6 text-sm">
                <div className="text-center"><div className="text-xs text-slate-700">Fill</div><div className="font-mono font-semibold">{pct(k.fillRate)}</div></div>
                <div className="text-center"><div className="text-xs text-slate-700">Recovery</div><div className="font-mono font-semibold">{pct(k.costRecovery)}</div></div>
                <div className="text-center"><div className="text-xs text-slate-700">Net P/(L)</div><div className={`font-mono font-semibold ${k.profitLoss>=0?"text-green-700":"text-red-600"}`}>{dollar(k.profitLoss)}</div></div>
              </div>
              <div className="flex items-center gap-2">
                {p.is_archived&&<span className="text-xs font-semibold px-1.5 py-0.5 rounded" style={{background:"#f1f5f9",color:"#64748b"}}>Archived</span>}
                <button onClick={e=>{e.stopPropagation();onDupSingle(p);}}
                  className="text-xs text-slate-700 hover:text-slate-800 font-medium px-2 py-1 rounded hover:bg-gray-200 transition">Copy</button>
                <Badge status={k.status}/>
              </div>
            </div>
          );
        })}</div>
      )}
    </div>
  );
}

const ADMIN_CUR = (()=>{const d=new Date();const y=d.getMonth()>=DISTRICT_CONFIG.fyStartMonth?d.getFullYear():d.getFullYear()-1;return `${y}-${y+1}`;})();
// Review fiscal years: 2021-2022 through two years past the current one, so the list grows on its own
const ADMIN_FYS = (()=>{const cur=parseInt(ADMIN_CUR.slice(0,4));const out=[];for(let y=2021;y<=cur+2;y++) out.push(`${y}-${y+1}`);return out;})();

// ─── Program Review Checklist ─────────────────────────────────────────────────
function ProgramReviewSection({db,programs=[],staffName="",isManager=false,targetProgram=null,onOpenProgram=null,listRequest=0}){
  const [reviews,setReviews]=useState([]);
  const [loading,setLoading]=useState(true);
  const [view,setView]=useState("list");
  const [editRow,setEditRow]=useState(null);
  const [detailRow,setDetailRow]=useState(null);
  const [confirm,setConfirm]=useState(null);
  const [fyFilter,setFyFilter]=useState("all");
  const [decFilter,setDecFilter]=useState("all");
  const [search,setSearch]=useState("");
  const [matchedProgram,setMatchedProgram]=useState(null);
  const [savedId,setSavedId]=useState(null);
  const [toast,setToast]=useState("");
  const [dbError,setDbError]=useState("");
  const [reviewMode,setReviewMode]=useState("full"); // "full" | "quick"
  const [autoSaving,setAutoSaving]=useState(false);

  const emptyForm={
    // Info
    program_name:"",supervisor:"",season:"",fy:ADMIN_CUR,review_date:new Date().toISOString().slice(0,10),
    classification:"Community Driven",target_age:"",seasons_offered:"",area:"",
    // Financial
    revenue:"",direct_costs:"",cost_recovery:"",prior_cr:"",
    below_50_cr:false,cr_action:"",fs_acceptable:true,fs_notes:"",fs_strengths:"",fs_concerns:"",
    // Data
    fill_rate:"",prior_fill_rate:"",seasons_below_threshold:"0",
    below_60_fill:false,needs_review:false,review_action:"",trend:"Stable",nps:"",
    da_notes:"",da_strengths:"",da_concerns:"",
    // Community
    enrollment:"",capacity:"",waitlist:"",
    retention_trend:"Stable",clear_audience:true,community_benefit:true,
    documented_need:false,ci_notes:"",ci_strengths:"",ci_concerns:"",
    // Space
    prime_time_use:"Strong",time_improvable:false,ratio_appropriate:true,space_notes:"",scheduling_changes:"",facility_barriers:"",
    // Innovation
    is_pilot:false,is_adaptation:false,pilot_goal:"",met_enrollment:false,met_financial:false,adaptation_made:"",future_potential:"",innovation_notes:"",
    // Decision
    decision:"Continue",decision_reason:"",action_items:"",next_review:"",pillars_met:"",redesign_strategies:"",gap_actions:"",
    // Quarterly / umbrella
    is_quarterly:false,review_quarter:"",
  };
  const [form,setForm]=useState(emptyForm);
  const [crManual,setCrManual]=useState(false); // true when user has typed CR% directly
  const [activeStep,setActiveStep]=useState(0);
  // Cost breakdown calculator for progress check-ins
  const BLANK_CALC={personnel:"",commodities:"",contractuals:"",other1:"",other2:"",facility_hours:"",ft_staff:""};
  const [costCalc,setCostCalc]=useState(BLANK_CALC);
  // Overhead % and facility rate come from the FY config table (same as calcCR).
  // Review FY is "2026-2027"; config is keyed "26-27".
  const reviewFyKey=(fy)=>{const f=String(fy||ADMIN_CUR);return f.length>=9?`${f.slice(2,4)}-${f.slice(-2)}`:f;};
  const costCalcTotals=(cc,fy)=>{
    const cfg=getFyConfig(reviewFyKey(fy));
    const direct=(parseFloat(cc.personnel)||0)+(parseFloat(cc.commodities)||0)+(parseFloat(cc.contractuals)||0)+(parseFloat(cc.other1)||0)+(parseFloat(cc.other2)||0);
    const overhead=direct*cfg.adminOverhead;
    const facility=(parseFloat(cc.facility_hours)||0)*cfg.facilityRate;
    const staff=parseFloat(cc.ft_staff)||0;
    return {direct,overhead,facility,staff,total:direct+overhead+facility+staff,cfg};
  };
  // The program record's actual cost lines, in calculator form.  The FT staff line is the
  // workload share calcCR charges the program, so Direct + Overhead + Facility + Staff = Total.
  const programLines=(match)=>{
    const src=withUmbrellaActuals(match); const cr=calcCR(match,"act_");
    const n=v=>{const x=Math.round(parseFloat(v)||0);return x>0?String(x):"";};
    const staff=Math.round((cr.ftStaff||0)+(cr.capitalInTotal?(cr.capital||0):0));
    return {personnel:n(src.act_personnel),commodities:n(src.act_commodities),contractuals:n(src.act_contractuals),other1:n(src.act_other1),other2:n(src.act_other2),facility_hours:n(src.act_facility_hours),ft_staff:staff>0?String(staff):""};
  };
  // The program record's headline figures, for the comparison panel on the Financial step
  const programFigures=(match)=>{
    const src=withUmbrellaActuals(match); const cr=calcCR(match,"act_"); const kpis=calcKPIs(match);
    return {revenue:Math.round(cr.revenue)||0,total:Math.round(cr.total)||0,crPct:kpis.costRecovery?Math.round(kpis.costRecovery*100):0,
      fillRate:kpis.fillRate?Math.round(kpis.fillRate*100):0,enrollment:parseInt(src.act_enrollment)||0,capacity:parseInt(src.act_capacity)||0,
      waitlist:src.waitlist!=null?src.waitlist:"",hasData:(cr.revenue>0||cr.total>0||(src.act_enrollment||0)>0)};
  };
  // Replace every figure on this review with the program record's current actuals
  function applyProgramFigures(){
    if(!matchedProgram) return;
    const pf=programFigures(matchedProgram);
    setCrManual(false);
    setCostCalc(programLines(matchedProgram));
    setForm(prev=>({...prev,revenue:pf.revenue||"",direct_costs:pf.total||"",cost_recovery:pf.crPct||"",
      fill_rate:pf.fillRate||"",enrollment:pf.enrollment||"",capacity:pf.capacity||"",waitlist:pf.waitlist}));
  }
  const updateCostCalc=(k,v)=>{
    const next={...costCalc,[k]:v};
    setCostCalc(next);
    pushCalcTotal(next);
  };
  const pushCalcTotal=(next)=>{
    const {total}=costCalcTotals(next,form.fy);
    if(total>0){
      setCrManual(false);
      // Set cost and recompute CR in one update so a stale crManual flag cannot block it
      setForm(prev=>{
        const cost=Math.round(total);
        const rev=parseFloat(prev.revenue)||0;
        return {...prev,direct_costs:cost,cost_recovery:cost>0&&rev>0?Math.round((rev/cost)*100):prev.cost_recovery};
      });
    }
  };

  const AGE_GROUPS=["All Ages","Early Childhood (0–5)","Children (6–12)","Youth (13–17)","Young Adults (18–34)","Adults (35–54)","Older Adults (55–64)","Seniors (65+)","Multigenerational / Family","Adaptive / Inclusive","Workforce / Special Interest"];
  const AREAS=["Adult General","Adult Sports","Aquatics","Camps","Clubhouse","Dance","Fitness","Golf Dome","Museum","Performing Arts","Seniors","Special Events","Youth General","Youth Sports","Other"];
  const SEASONS_LIST=[...SEASONS];   // same words as the program record ("All Year", not "Annual" / "Year-Round")
  const seasonOptions=cur=>["",...SEASONS,...(cur&&!SEASONS.includes(cur)?[cur]:[])];   // keep an old saved value selectable
  const DECISIONS=["Continue","Adjust","Redesign","Expand","Pilot Again","Sunset Review"];
  // 110% gap actions, in the order they are tried
  const GAP_ACTIONS=[
    {id:"metrics",   label:"1. Analyze the metrics",            detail:"Check enrollment, capacity, satisfaction and impact before touching price.  Is the gap a volume problem or a price problem?"},
    {id:"costs",     label:"2. Analyze direct vs indirect cost", detail:"Can direct cost come down (instructor rate, supplies, hours) without hurting the program?  Indirect cost is a district decision, not a program one."},
    {id:"market",    label:"3. Market based fee increase",       detail:"Raise the fee toward the target floor within the annual cap and phase in period (Formula Config), checked against what neighboring districts charge."},
    {id:"sponsor",   label:"4. Sponsorship",                     detail:"Find a sponsor or grant to cover part of the cost so participants do not carry all of it."},
    {id:"partner",   label:"5. Partnership",                     detail:"Share delivery or space with a school, club or another district to cut cost or grow enrollment."},
    {id:"divest",    label:"6. Divest",                          detail:"After four seasons below target with the steps above tried, stop offering it or hand it to a partner."},
  ];
  const CLASSIFICATIONS=["Community Driven","Both","Revenue Driven"];
  const TRENDS=["Growing","Stable","Declining","New"];
  const PRIME=["Strong","Moderate","Underutilized"];
  const RETENTION_OPTS=["Improving","Stable","Declining","N/A – First Season"];
  const WEAK_OPTS=["0","1","2","3+"];
  const dcColor={"Continue":"#84BD00","Adjust":"#F6AB00","Redesign":"#E35205","Expand":"#00A9CE","Pilot Again":"#990066","Sunset Review":"#E35205"};

  const STEPS=[
    {label:"Program Info",icon:"📋"},
    {label:"Financial",icon:"💰"},
    {label:"Data",icon:"📊"},
    {label:"Community",icon:"🤝"},
    {label:"Space & Innovation",icon:"🏢"},
    {label:"Decision",icon:"✅"},
  ];

  async function load(localRow){
    setLoading(true);
    setDbError("");
    const {data,error}=await db.from("admin_reviews").select("*").order("created_at",{ascending:false});
    if(error){
      setDbError("Could not load reviews: "+error.message+". Check Supabase RLS policies on admin_reviews table — staff may need SELECT access.");
      if(localRow) setReviews(prev=>{
        const exists=prev.find(r=>r.id===localRow.id);
        return exists?prev:[localRow,...prev];
      });
    } else {
      setReviews(data||[]);
    }
    setLoading(false);
  }
  useEffect(()=>{load();},[]);

  function s(k,v){
    setForm(prev=>{
      const next={...prev,[k]:v};
      // Auto-calc CR% from revenue / direct_costs unless user has manually overridden it
      if((k==="revenue"||k==="direct_costs")&&!crManual){
        const rev=parseFloat(k==="revenue"?v:next.revenue)||0;
        const cost=parseFloat(k==="direct_costs"?v:next.direct_costs)||0;
        if(cost>0) next.cost_recovery=Math.round((rev/cost)*100);
      }
      return next;
    });
  }

  // One matcher for every place the review section needs "the program record this
  // review is about".  Program records store year as "26-27"; the review form stores
  // FY as "2026-2027" — the last two characters are the only reliable bridge.
  // Searches ALL programs (not the staff-filtered list) so a supervisor reviewing a
  // program owned by someone else still gets live numbers.
  function findProgramFor(name,fy,season){
    if(!name||!programs||!programs.length) return null;
    const yr=String(fy||ADMIN_CUR).slice(-2);
    const n=name.toLowerCase().trim();
    const cands=programs.filter(p=>p.name?.toLowerCase().trim()===n&&!p.is_archived&&!p.is_deleted&&String(p.year||"").slice(-2)===yr);
    if(!cands.length) return null;
    const norm=x=>["Annual","Year-Round","All Year","Year Round"].includes(x)?"All Year":x;
    if(season){const bySeason=cands.find(p=>norm(p.season)===norm(season)); if(bySeason) return bySeason;}
    return cands[0];
  }

  // Auto-match program from programs list when name changes.
  // Pass fy/season explicitly when re-matching after those fields change.
  function handleProgramName(name,fyOverride,seasonOverride){
    s("program_name",name);
    if(!programs||!programs.length) return;
    const fy=fyOverride||form.fy||ADMIN_CUR;
    const season=seasonOverride!==undefined?seasonOverride:form.season;
    const match=findProgramFor(name,fy,season);
    if(match){
      // calcKPIs/calcCR roll up umbrella sessions automatically; use the rolled-up
      // record for enrollment/capacity/waitlist too so the form matches the numbers.
      const src=withUmbrellaActuals(match);
      const kpis=calcKPIs(match);
      const cr=calcCR(match,"act_");
      setCrManual(false);
      setMatchedProgram(match);
      setForm(prev=>{
      const typed=v=>v!==""&&v!=null&&v!==0&&v!=="0";
      const keep=(v,c)=>prev.is_quarterly&&typed(v)?v:c;
      return ({
        ...prev,
        program_name:name,
        supervisor:prev.supervisor||match.staff_name||"",
        area:match.area||prev.area,
        // The reviewer's season choice wins; only fill it in when blank
        season:prev.season||match.season||"",
        classification:match.classification||prev.classification,
        // Full reviews always take the program's figures.  Progress check-ins start from
        // the program's actuals to date as well, but never overwrite a figure already
        // typed for the quarter (the check-in's own numbers stay as written).
        fill_rate:keep(prev.fill_rate,(kpis.fillRate?Math.round(kpis.fillRate*100):"")),
        cost_recovery:keep(prev.cost_recovery,(kpis.costRecovery?Math.round(kpis.costRecovery*100):"")),
        revenue:keep(prev.revenue,(Math.round(cr.revenue)||"")),
        direct_costs:keep(prev.direct_costs,(Math.round(cr.total)||"")),
        // actuals — participation
        enrollment:keep(prev.enrollment,src.act_enrollment||""),
        capacity:keep(prev.capacity,src.act_capacity||""),
        waitlist:keep(prev.waitlist,src.waitlist!=null?src.waitlist:""),
        // quality & trend
        nps:match.nps||"",
        trend:match.trend||"Stable",
        // auto-calculate seasons below threshold from program history
        seasons_below_threshold:(()=>{
          const history=(programs||[]).filter(p=>
            p.name?.toLowerCase()===name.toLowerCase()&&
            p.area===match.area&&
            p.id!==match.id
          );
          const weakSeasons=history.filter(p=>{
            const k=calcKPIs(p);
            return k.fillRate>0&&(k.fillRate<0.6||k.costRecovery<0.5);
          }).length;
          return weakSeasons>3?"3+":String(weakSeasons);
        })(),
      });});
      // Load the cost lines into the calculator unless the reviewer already typed some
      setCostCalc(cc=>Object.values(cc).some(v=>v!==""&&v!=null)?cc:programLines(match));
    } else {
      setMatchedProgram(null);
    }
  }

  // Arrived here from a program's "Program Reviews" link: filter the list to that
  // program and clear any other filters so its history is the first thing shown.
  useEffect(()=>{
    if(!targetProgram) return;
    setSearch(targetProgram.name||"");
    setFyFilter("all");setDecFilter("all");
    setView("list");setDetailRow(null);
  },[targetProgram]);
  // Clicking the Program Review tab itself always lands on the full list
  useEffect(()=>{
    if(!listRequest) return;
    setView("list"); setEditRow(null); setDetailRow(null); setSearch(""); setMatchedProgram(null);
  },[listRequest]);

  // Start a new review pre-filled for a specific program record
  function startNewFor(p){
    const fy=ADMIN_FYS.find(f=>f.slice(-2)===String(p.year||"").slice(-2))||ADMIN_CUR;
    startNew("full",{fy,season:SEASONS_LIST.includes(p.season)?p.season:"",program_name:""});
    // Let the form mount, then run the matcher with the season/FY already set
    setTimeout(()=>handleProgramName(p.name||"",fy,SEASONS_LIST.includes(p.season)?p.season:""),0);
  }

  // Re-match when the reviewer changes Season or Fiscal Year after typing the name,
  // so the actuals always come from the record for the season being reviewed.
  // Progress check-ins keep anything already typed; only blank figures are filled.
  useEffect(()=>{
    if(!form.program_name) return;
    if(!programs||!programs.length) return;
    const m=findProgramFor(form.program_name,form.fy,form.season);
    if(m&&m.id!==matchedProgram?.id) handleProgramName(form.program_name,form.fy,form.season);
    else if(!m&&matchedProgram) setMatchedProgram(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[form.fy,form.season,programs]);

  // Prior season lookup — same program name, same season, one FY earlier
  function priorSeasonData(name,season,fy){
    if(!name) return null;
    const fyIdx=ADMIN_FYS.indexOf(fy||ADMIN_CUR);
    const priorFY=fyIdx>0?ADMIN_FYS[fyIdx-1]:null;
    if(!priorFY) return null;
    const prior=findProgramFor(name,priorFY,season);
    if(!prior) return null;
    const kpis=calcKPIs(prior);
    return{
      fill_rate:kpis.fillRate?Math.round(kpis.fillRate*100):null,
      cost_recovery:kpis.costRecovery?Math.round(kpis.costRecovery*100):null,
      enrollment:withUmbrellaActuals(prior).act_enrollment,
      fy:priorFY,
    };
  }

  // History from past reviews
  function reviewHistory(name){
    return reviews.filter(r=>r.program_name?.toLowerCase()===name?.toLowerCase())
      .sort((a,b)=>new Date(b.review_date)-new Date(a.review_date));
  }

  function computePillars(f){
    const cr=parseFloat(f.cost_recovery)||0;
    const fr=parseFloat(f.fill_rate)||0;
    const wk=parseInt(f.seasons_below_threshold)||0;
    const p1=f.fs_acceptable&&cr>=50;
    const p2=fr>=60&&wk<2;
    const p3=f.clear_audience&&f.community_benefit;
    const p4=f.prime_time_use!=="Underutilized"&&f.ratio_appropriate;
    const p5=!f.is_pilot||(f.met_enrollment&&f.met_financial);
    return[
      {n:1,label:"Fiscal Sustainability",met:p1,required:true,color:"#5C462B"},
      {n:2,label:"Data & Accountability",met:p2,required:true,color:"#5C462B"},
      {n:3,label:"Community Impact",met:p3,required:false,color:"#00A9CE"},
      {n:4,label:"Space Optimization",met:p4,required:false,color:"#990066"},
      {n:5,label:"Innovation",met:p5,required:false,color:"#D4850A"},
    ];
  }

  // Shared payload builder — used by both save() and autoSave()
  function buildReviewPayload(pillarsStr){
    return {
      program_name:form.program_name||"",
      supervisor:form.supervisor||"",
      season:form.season||"",
      fy:form.fy||"",
      review_date:form.review_date||new Date().toISOString().slice(0,10),
      classification:form.classification||"",
      target_age:form.target_age||"",
      seasons_offered:parseInt(form.seasons_offered)||0,
      area:form.area||"",
      revenue:parseFloat(form.revenue)||0,
      direct_costs:parseFloat(form.direct_costs)||0,
      cost_recovery:parseFloat(form.cost_recovery)||0,
      prior_cr:parseFloat(form.prior_cr)||0,
      below_50_cr:!!form.below_50_cr,
      cr_action:form.cr_action||"",
      fs_acceptable:form.fs_acceptable!==false,
      fs_notes:form.fs_notes||"",
      fs_strengths:form.fs_strengths||"",
      fs_concerns:form.fs_concerns||"",
      fill_rate:parseFloat(form.fill_rate)||0,
      prior_fill_rate:parseFloat(form.prior_fill_rate)||0,
      seasons_below_threshold:parseInt(form.seasons_below_threshold)||0,
      below_60_fill:!!form.below_60_fill,
      needs_review:!!form.needs_review,
      review_action:form.review_action||"",
      trend:form.trend||"Stable",
      nps:form.nps?parseInt(form.nps):null,
      da_notes:form.da_notes||"",
      da_strengths:form.da_strengths||"",
      da_concerns:form.da_concerns||"",
      enrollment:parseInt(form.enrollment)||0,
      capacity:parseInt(form.capacity)||0,
      waitlist:parseInt(form.waitlist)||0,
      retention_trend:form.retention_trend||"",
      clear_audience:form.clear_audience!==false,
      community_benefit:form.community_benefit!==false,
      documented_need:!!form.documented_need,
      ci_notes:form.ci_notes||"",
      ci_strengths:form.ci_strengths||"",
      ci_concerns:form.ci_concerns||"",
      prime_time_use:form.prime_time_use||"",
      time_improvable:!!form.time_improvable,
      ratio_appropriate:form.ratio_appropriate!==false,
      space_notes:form.space_notes||"",
      scheduling_changes:form.scheduling_changes||"",
      facility_barriers:form.facility_barriers||"",
      is_pilot:!!form.is_pilot,
      is_adaptation:!!form.is_adaptation,
      pilot_goal:form.pilot_goal||"",
      met_enrollment:!!form.met_enrollment,
      met_financial:!!form.met_financial,
      adaptation_made:form.adaptation_made||"",
      future_potential:form.future_potential||"",
      innovation_notes:form.innovation_notes||"",
      decision:form.decision||"Continue",
      decision_reason:form.decision_reason||"",
      action_items:form.action_items||"",
      next_review:form.next_review||null,
      pillars_met:pillarsStr,
      redesign_strategies:form.redesign_strategies||"",
      gap_actions:form.gap_actions||"",
      is_quarterly:!!form.is_quarterly,
      review_quarter:form.review_quarter||"",
    };
  }

  const pillars=computePillars(form);
  const metCount=pillars.filter(p=>p.met).length;
  const requiredMet=pillars.filter(p=>p.required).every(p=>p.met);
  const overallPass=metCount>=3&&requiredMet;

  async function save(){
    const pillarsStr=pillars.filter(p=>p.met).map(p=>p.n).join(",");
    const d=buildReviewPayload(pillarsStr);
    let savedRow;
    try {
      if(editRow){
        const {error:e}=await db.from("admin_reviews").update(d).eq("id",editRow.id);
        if(e) throw e;
        savedRow=editRow;
      } else {
        const {data:ins,error:e}=await db.from("admin_reviews").insert(d).select().single();
        if(e) throw e;
        savedRow=ins;
      }
    } catch(err){
      setDbError("Failed to save review: "+(err.message||"unknown error")+". Please try again.");
      return;
    }
    // Clear all filters so the review is visible, then highlight it
    setFyFilter("all");setDecFilter("all");setSearch("");
    setSavedId(savedRow?.id||null);
    setToast(editRow?"Review updated ✓":"Review saved ✓");
    setTimeout(()=>{setToast("");setSavedId(null);},5000);
    await load(savedRow); // pass savedRow so it shows even if RLS blocks SELECT
    setView("list");setEditRow(null);setForm(emptyForm);setActiveStep(0);setMatchedProgram(null);
  }

  async function del(id){
    const {error:e}=await db.from("admin_reviews").delete().eq("id",id);
    if(e){setDbError("Failed to delete review: "+e.message);return;}
    setConfirm(null);load();
  }

  // Auto-save on Next — saves current form state without leaving the form
  async function autoSave(){
    if(autoSaving) return;
    setAutoSaving(true);
    const pillarsStr=computePillars(form).filter(p=>p.met).map(p=>p.n).join(",");
    const d=buildReviewPayload(pillarsStr);
    try {
      if(editRow){
        const {error:e}=await db.from("admin_reviews").update(d).eq("id",editRow.id);
        if(e) throw e;
      } else {
        // First auto-save: insert and store row so subsequent saves are updates
        const {data:ins,error:e}=await db.from("admin_reviews").insert(d).select().single();
        if(e) throw e;
        if(ins) setEditRow(ins);
      }
    } catch(err){
      setDbError("Auto-save failed: "+(err.message||"unknown error"));
    }
    setAutoSaving(false);
  }

  function startNew(mode="full",preset=null){
    setEditRow(null);
    setCrManual(false);
    setCostCalc(BLANK_CALC);
    setForm({...emptyForm, supervisor: isManager ? "" : staffName, ...(preset||{})});
    setActiveStep(0);setMatchedProgram(null);setReviewMode(mode);setView("form");
  }
  function startEdit(r){
    setEditRow(r);
    setCrManual(false);
    setCostCalc(BLANK_CALC);
    // Progress check-ins hold period figures staff typed by hand — never overwrite those.
    // Annual reviews refresh from the matching program record (same FY and season).
    const prog=r.is_quarterly?null:findProgramFor(r.program_name,r.fy,r.season);
    setMatchedProgram(prog||findProgramFor(r.program_name,r.fy,r.season));
    const freshCR=prog?calcCR(prog,"act_"):null;
    const freshRev=freshCR&&freshCR.revenue>0?Math.round(freshCR.revenue):(r.revenue||"");
    const freshCost=freshCR&&freshCR.total>0?Math.round(freshCR.total):(r.direct_costs||"");
    const autoCRPct=(parseFloat(freshCost)>0)?Math.round((parseFloat(freshRev)||0)/parseFloat(freshCost)*100):(r.cost_recovery||"");
    setForm({...emptyForm,...r,
      revenue:freshRev,
      direct_costs:freshCost,
      cost_recovery:autoCRPct,prior_cr:r.prior_cr||"",
      fill_rate:r.fill_rate||"",prior_fill_rate:r.prior_fill_rate||"",
      cancellation_rate:r.cancellation_rate||"",
      enrollment:r.enrollment||"",capacity:r.capacity||"",
      waitlist:r.waitlist||"",nps:r.nps||"",
      retention_rate:r.retention_rate||"",
      seasons_below_threshold:r.seasons_below_threshold!=null?String(r.seasons_below_threshold):"0",
    });
    setActiveStep(0);setView("form");
  }

  // Debug: log every time filtered recalculates
  const filtered=reviews.filter(r=>{
    // Staff only see reviews where they are the supervisor (case-insensitive)
    // Always show the just-saved review regardless of name match
    if(!isManager && staffName && r.id!==savedId) {
      // Staff see reviews they wrote and reviews of programs they run (primary or co staff)
      const me=staffName.toLowerCase().trim();
      const sup=(r.supervisor||"").toLowerCase().trim();
      const pn=(r.program_name||"").toLowerCase().trim();
      const runsIt=programs.some(p=>(p.name||"").toLowerCase().trim()===pn&&((p.staff_name||"").toLowerCase().trim()===me||(p.co_staff_name||"").toLowerCase().trim()===me));
      if(sup!==me&&!runsIt) return false;
    }
    if(fyFilter!=="all"&&r.fy!==fyFilter) return false;
    if(decFilter!=="all"&&r.decision!==decFilter) return false;
    if(search&&!r.program_name?.toLowerCase().includes(search.toLowerCase())&&!r.supervisor?.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  // Programs this person can review: staff see only their own, managers see all
  // Sort so current FY programs come first — ensures find() picks the most recent record
  const reviewablePrograms = (isManager
    ? (programs||[])
    : (programs||[]).filter(p=>p.staff_name?.toLowerCase().trim()===staffName.toLowerCase().trim())
  ).sort((a,b)=>{
    const fyA=ADMIN_FYS.indexOf(a.year&&a.year.length===9?a.year:ADMIN_FYS.find(f=>f.endsWith(a.year?.slice(-2)||""))||"");
    const fyB=ADMIN_FYS.indexOf(b.year&&b.year.length===9?b.year:ADMIN_FYS.find(f=>f.endsWith(b.year?.slice(-2)||""))||"");
    return fyB-fyA;
  });

  // ── Helper sub-components ──────────────────────────────────────────────────
  const inp=(label,key,type="text",opts=null,req=false,hint="")=>(
    <div>
      <label className="block text-xs font-semibold text-slate-700 mb-1">{label}{req&&<span className="text-red-400 ml-0.5">*</span>}</label>
      {opts?(
        <select value={form[key]||""} onChange={e=>s(key,e.target.value)} className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
          {opts.map(o=><option key={o}>{o}</option>)}
        </select>
      ):(
        <input type={type}
          value={type==="number"?(form[key]===0||form[key]==="0"?"0":form[key]||""):form[key]||""}
          onChange={e=>s(key,type==="number"?(e.target.value===""?0:parseFloat(e.target.value)||0):e.target.value)}
          inputMode={type==="number"?"decimal":undefined}
          className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2"
          style={type==="number"?{MozAppearance:"textfield"}:{}}/>
      )}
      {hint&&<div className="text-xs text-slate-700 mt-0.5">{hint}</div>}
    </div>
  );

  const chk=(label,key,detail="")=>(
    <label className="flex items-start gap-3 cursor-pointer p-3 rounded-lg border border-slate-100 hover:bg-gray-200">
      <input type="checkbox" checked={!!form[key]} onChange={e=>s(key,e.target.checked)} className="mt-0.5 shrink-0"/>
      <div><div className="text-sm font-medium text-slate-800">{label}</div>{detail&&<div className="text-xs text-slate-700 mt-0.5">{detail}</div>}</div>
    </label>
  );

  const ta=(label,key,rows=2,placeholder="")=>(
    <div>
      <label className="block text-xs font-semibold text-slate-700 mb-1">{label}</label>
      <textarea value={form[key]||""} onChange={e=>s(key,e.target.value)} rows={rows} placeholder={placeholder}
        className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 resize-none"/>
    </div>
  );

  const scPair=(sKey,cKey)=>(
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 mt-1">
      <div>
        <label className="block text-xs font-semibold text-green-700 mb-1">✓ Strengths</label>
        <textarea value={form[sKey]||""} onChange={e=>s(sKey,e.target.value)} rows={2}
          placeholder="What is working well…"
          className="w-full text-sm rounded-lg border border-green-100 bg-green-50 px-3 py-2 resize-none"/>
      </div>
      <div>
        <label className="block text-xs font-semibold font-bold mb-1">⚠ Concerns</label>
        <textarea value={form[cKey]||""} onChange={e=>s(cKey,e.target.value)} rows={2}
          placeholder="What needs attention…"
          className="w-full text-sm rounded-lg border border-amber-100  px-3 py-2 resize-none"/>
      </div>
    </div>
  );

  const divider=(label)=>(
    <div className="flex items-center gap-2 my-1">
      <div className="h-px flex-1 bg-gray-200"/>
      <span className="text-xs text-slate-700 font-semibold uppercase tracking-widest">{label}</span>
      <div className="h-px flex-1 bg-gray-200"/>
    </div>
  );

  const delta=(cur,prior,suffix="%",invert=false)=>{
    if(cur===""||cur===null||prior===""||prior===null) return null;
    const diff=parseFloat(cur)-parseFloat(prior);
    if(isNaN(diff)) return null;
    const good=invert?diff<=0:diff>=0;
    return(
      <span className="text-xs font-bold ml-1" style={{color:good?"#84BD00":"#E35205"}}>
        {diff>=0?"+":""}{diff.toFixed(1)}{suffix} vs prior
      </span>
    );
  };

  // ── LIST VIEW ─────────────────────────────────────────────────────────────
  if(view==="list") return(
    <div>
      {isManager&&(
        <div className="rounded border border-slate-200 p-4 mb-5 flex items-start gap-3" style={{background:"#f8fafc"}}>
          <span className="text-lg shrink-0">📋</span>
          <div>
            <div className="font-bold text-slate-800 text-sm mb-1">Why {DISTRICT_CONFIG.shortName} does Program Reviews</div>
            <p className="text-xs text-slate-700 leading-relaxed">Program reviews are how {DISTRICT_CONFIG.shortName} makes intentional, documented decisions about its programming portfolio — a direct commitment from the 2025–2028 Strategic Plan's focus on fiscal sustainability and data-driven management. Every review creates a permanent record of why a program was continued, adjusted, expanded, or sunset, grounded in the 110% cost recovery framework. This protects the district from reactive decision-making, gives the board confidence that programming choices are strategic, and helps BGPD move its overall program margin toward long-term financial health. Complete a review for every program at the end of each season it runs.</p>
          </div>
        </div>
      )}
      {toast&&(
        <div className="mb-4 flex items-center gap-3 px-4 py-3 rounded text-sm font-semibold text-green-800 bg-green-50 border border-green-200">
          <span className="text-lg">✓</span>{toast}
        </div>
      )}
      {dbError&&(
        <div className="mb-4 px-4 py-3 rounded text-sm text-red-700 bg-red-50 border border-red-200 space-y-1">
          <div className="font-bold">⚠ Database access issue</div>
          <div className="text-xs">{dbError}</div>
          <div className="text-xs font-semibold mt-1">Quick fix — run this in Supabase SQL Editor:<br/>
            <code className="bg-red-100 px-1 rounded">ALTER TABLE admin_reviews ENABLE ROW LEVEL SECURITY;</code><br/>
            <code className="bg-red-100 px-1 rounded">CREATE POLICY "allow_all" ON admin_reviews FOR ALL USING (true) WITH CHECK (true);</code>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="font-bold font-semibold" style={{fontSize:"18px"}}>Program Review Checklist</h2>
          <p className="text-sm text-slate-700 mt-0.5">
            {isManager
              ? "All program reviews — visible to managers"
              : `Your program reviews — complete one after each season`}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {isManager&&filtered.length>0&&(
            <button onClick={()=>{
              const rows=filtered.map(r=>[
                r.program_name,r.supervisor,r.area,r.season,r.fy,r.review_date,
                r.fill_rate||0,r.cost_recovery||0,r.revenue||0,r.direct_costs||0,
                r.trend,r.decision,r.pillars_met,r.action_items||""
              ].map(v=>`"${String(v||"").replace(/"/g,'""')}"`).join(","));
              const headers=["Program","Supervisor","Area","Season","FY","Review Date","Fill %","CR %","Revenue","Total Program Cost","Trend","Decision","Pillars Met","Action Items"].join(",");
              const blob=new Blob([headers+"\n"+rows.join("\n")],{type:"text/csv"});
              const a=document.createElement("a");
              a.href=URL.createObjectURL(blob);
              a.download=`${DISTRICT_CONFIG.reportPrefix}_Program_Reviews_${new Date().toISOString().slice(0,10)}.csv`;
              a.click();
            }} className="px-4 py-2 text-sm font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-gray-200 transition">
              ↓ Export CSV
            </button>
          )}
          <button onClick={()=>startNew("quick")} className="px-4 py-2 text-sm font-bold rounded-lg text-white" style={{background:"#00A9CE",color:"#5C462B"}}>
            ⚡ Quick Review
          </button>
          <button onClick={()=>startNew("full")} className="px-4 py-2 text-sm font-bold rounded-lg text-white" style={{background:"#00A9CE"}}>
            + Full Review
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6 mb-6">
        {[
          {label:"Total",value:reviews.length,accent:"#00A9CE"},
          {label:"Continue",value:reviews.filter(r=>r.decision==="Continue").length,accent:"#84BD00"},
          {label:"Adjust",value:reviews.filter(r=>r.decision==="Adjust").length,accent:"#F6AB00"},
          {label:"Expand",value:reviews.filter(r=>r.decision==="Expand").length,accent:"#00A9CE"},
          {label:"Redesign",value:reviews.filter(r=>r.decision==="Redesign").length,accent:"#E35205"},
          {label:"Sunset",value:reviews.filter(r=>r.decision==="Sunset Review").length,accent:"#E35205",filter:"Sunset Review"},
        ].map(c=>(
          <div key={c.label} className="bg-white rounded border border-slate-100 shadow-sm p-3 text-center cursor-pointer hover:border-slate-200 transition"
            onClick={()=>{const fv=c.filter||c.label;setDecFilter(decFilter===fv||(c.label==="Total"&&decFilter==="all")?"all":c.label==="Total"?"all":fv);}}>
            <div className="text-2xl font-black" style={{color:c.accent}}>{c.value}</div>
            <div className="text-xs text-slate-700 mt-0.5">{c.label}</div>
          </div>
        ))}
      </div>

      {targetProgram&&search&&search.toLowerCase()===String(targetProgram.name||"").toLowerCase()&&(
        <div className="rounded border px-4 py-3 mb-5 flex flex-wrap items-center gap-3 text-sm" style={{background:"#E6F6FB",borderColor:"rgba(0,169,206,0.35)"}}>
          <span className="font-bold text-slate-800">Reviews for {targetProgram.name}</span>
          <span className="text-xs text-slate-600">{targetProgram.season?`${targetProgram.season} · `:""}FY {toFY(targetProgram.year)}{targetProgram.area?` · ${targetProgram.area}`:""}</span>
          <span className="ml-auto flex items-center gap-2">
            <button onClick={()=>startNewFor(targetProgram)} className="text-xs font-bold px-3 py-1.5 rounded text-white" style={{background:"#00A9CE"}}>+ New review for this program</button>
            {onOpenProgram&&<button onClick={()=>onOpenProgram(targetProgram)} className="text-xs font-bold px-3 py-1.5 rounded" style={{background:"#fff",color:"#007A99",border:"1px solid rgba(0,169,206,0.4)"}}>← Back to program</button>}
          </span>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded border border-slate-100 shadow-sm p-4 flex flex-wrap gap-3 items-center mb-5">
        <input value={search} onChange={e=>setSearch(e.target.value)} autoComplete="off" placeholder="Search program or supervisor…"
          className="flex-1 min-w-48 text-sm rounded-lg border border-slate-200 px-3 py-1.5"/>
        <select value={fyFilter} onChange={e=>setFyFilter(e.target.value)} className="text-sm rounded-lg border border-slate-200 px-3 py-1.5 bg-white">
          <option value="all">All FYs</option>
          {ADMIN_FYS.map(f=><option key={f}>{f}</option>)}
        </select>
        <select value={decFilter} onChange={e=>setDecFilter(e.target.value)} className="text-sm rounded-lg border border-slate-200 px-3 py-1.5 bg-white">
          <option value="all">All Decisions</option>
          {DECISIONS.map(d=><option key={d}>{d}</option>)}
        </select>
        {(search||fyFilter!=="all"||decFilter!=="all")&&(
          <button onClick={()=>{setSearch("");setFyFilter("all");setDecFilter("all");}} className="text-xs text-slate-700 hover:text-slate-700">Clear</button>
        )}
        <span className="text-xs text-slate-700 ml-auto">{filtered.length} review{filtered.length!==1?"s":""}</span>
      </div>

      {filtered.length===0?(
        <div className="bg-white rounded border border-slate-100 p-12 text-center text-slate-700">
          <div className="text-4xl mb-3">📋</div>
          <div className="font-semibold text-slate-700 mb-1">No reviews yet</div>
          <div className="text-sm">{isManager ? 'Click "+ New Review" to log the first review.' : 'Click "+ New Review" to review one of your programs.'}</div>
        </div>
      ):(
        <div className="bg-white rounded border border-slate-100 shadow-sm overflow-hidden">
          {filtered.map((r,i)=>{
            const pMet=(r.pillars_met||"").split(",").filter(Boolean).length;
            const dc=dcColor[r.decision]||"#64748b";
            const frDelta=r.prior_fill_rate?r.fill_rate-r.prior_fill_rate:null;
            // Match the program record for this review's FY and season so CR/fill are live.
            // Progress check-ins hold their own period figures — always show what was saved.
            const currentProg=r.is_quarterly?null:findProgramFor(r.program_name,r.fy,r.season);
            const liveCRCalc=currentProg?calcCR(currentProg,"act_"):null;
            const currentCR=liveCRCalc&&liveCRCalc.total>0?Math.round(liveCRCalc.crPct*100):null;
            const currentFill=liveCRCalc&&liveCRCalc.capacity>0?Math.round(liveCRCalc.fillRate*100):null;
            // Show live figures when available; fall back to saved snapshot
            const displayCR=currentCR!==null?currentCR:(r.cost_recovery||0);
            const displayFill=currentFill!==null?currentFill:(r.fill_rate||0);
            const crMismatch=currentCR!==null&&r.cost_recovery&&Math.abs(currentCR-(r.cost_recovery||0))>2;
            return(
              <div key={r.id} className={`${i>0?"border-t border-slate-50":""} px-4 py-4 flex items-start gap-4 hover:bg-gray-200 transition ${savedId===r.id?"bg-green-50 border-l-4 border-green-400":""}`}>
                <div className="shrink-0 mt-0.5 w-24 text-center">
                  <span className="inline-block px-2 py-1 rounded text-xs font-bold text-white w-full" style={{background:dc}}>{r.decision||"—"}</span>
                  <div className="text-xs text-slate-700 mt-1">{r.season} {r.fy?.slice(2,4)}</div>
                </div>
                <div className="flex-1 min-w-0">
                  <button type="button" onClick={()=>{setDetailRow(r);setView("detail");}}
                    className="font-bold text-left hover:underline" style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer",fontSize:"inherit"}}
                    title="Open this review">{r.program_name}</button>
                  <div className="text-xs text-slate-700 mt-0.5">{r.supervisor}{r.area?` · ${r.area}`:""} · {r.season&&r.fy?`${r.season} FY ${r.fy} · `:""}{r.review_date}{r.is_quarterly&&r.review_quarter&&<span className="ml-2 px-1.5 py-0.5 rounded font-bold" style={{background:"#E6F6FB",color:"#007A99"}}>{r.review_quarter} check-in</span>}
                    {r.updated_at&&<span className="ml-2 text-slate-400">· saved {new Date(r.updated_at).toLocaleDateString()}</span>}
                    {onOpenProgram&&(currentProg||findProgramFor(r.program_name,r.fy,r.season))&&(
                      <button type="button" onClick={e=>{e.stopPropagation();onOpenProgram(currentProg||findProgramFor(r.program_name,r.fy,r.season));}}
                        className="ml-2 font-bold" style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer"}}>Open program →</button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs">
                    <span className="text-slate-700">Fill: <span className="font-bold">{displayFill}%</span>
                      {frDelta!==null&&<span style={{color:frDelta>=0?"#84BD00":"#E35205",marginLeft:"3px"}}>{frDelta>=0?"▲":"▼"}{Math.abs(frDelta).toFixed(0)}pp</span>}
                    </span>
                    <span className="text-slate-700">CR: <span className="font-bold">{displayCR}%</span>
                      {crMismatch&&<span className="ml-1.5 px-1.5 py-0.5 rounded text-xs font-bold" style={{background:"#FEF3C7",color:"#92400E"}}>submitted: {r.cost_recovery}%</span>}
                    </span>
                    {r.seasons_below_threshold>0&&<span className="font-semibold" style={{color:r.seasons_below_threshold>=2?"#E35205":"#F6AB00"}}>{r.seasons_below_threshold} season{r.seasons_below_threshold>1?"s":""} below threshold</span>}
                    <span style={{color:pMet>=3?"#84BD00":"#E35205"}} className="font-semibold">{pMet}/5 pillars</span>
                    {r.next_review&&<span className="text-slate-700">→ {r.next_review}</span>}
                  </div>
                  {r.action_items&&(
                    <div className="mt-1.5 text-xs text-slate-700 italic truncate">Action: {r.action_items}</div>
                  )}
                </div>
                <div className="flex gap-2 shrink-0">
                  <button onClick={()=>{setDetailRow(r);setView("detail");}} className="p-2 rounded-lg bg-gray-200 hover:bg-slate-200 text-xs text-slate-700">👁</button>
                  <button onClick={()=>startEdit(r)} className="p-2 rounded-lg bg-gray-200 hover:bg-slate-200 text-xs text-slate-700">✏</button>
                  <button onClick={()=>setConfirm(r.id)} className="p-2 rounded-lg bg-red-50 hover:bg-red-100 text-xs text-red-400">✕</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {confirm&&<ConfirmModal message="Delete this review? This cannot be undone." onConfirm={()=>del(confirm)} onCancel={()=>setConfirm(null)} confirmLabel="Delete" confirmColor="#E35205"/>}
    </div>
  );

  // ── DETAIL VIEW ───────────────────────────────────────────────────────────
  if(view==="detail"&&detailRow){
    const r=detailRow;
    const pMet=(r.pillars_met||"").split(",").filter(Boolean);
    // Live figures from the program record this review is about (annual reviews only)
    const liveProg=findProgramFor(r.program_name,r.fy,r.season);
    const liveCR=liveProg&&!r.is_quarterly?calcCR(liveProg,"act_"):null;
    const liveSrc=liveProg?withUmbrellaActuals(liveProg):null;
    const live=liveCR&&liveCR.total>0?{
      revenue:Math.round(liveCR.revenue),cost:Math.round(liveCR.total),
      cr:Math.round(liveCR.crPct*100),fill:liveCR.capacity>0?Math.round(liveCR.fillRate*100):null,
      enrollment:liveSrc.act_enrollment||0,capacity:liveSrc.act_capacity||0,
    }:null;
    const liveDiffers=live&&(Math.abs(live.cr-(r.cost_recovery||0))>2||Math.abs(live.revenue-(r.revenue||0))>1||Math.abs(live.cost-(r.direct_costs||0))>1);
    const canRefresh=!!live&&(isManager||(r.supervisor||"").toLowerCase().trim()===staffName.toLowerCase().trim());
    async function refreshFromProgram(){
      if(!live) return;
      const patch={revenue:live.revenue,direct_costs:live.cost,cost_recovery:live.cr,
        ...(live.fill!=null?{fill_rate:live.fill}:{}),enrollment:live.enrollment,capacity:live.capacity,updated_at:new Date().toISOString()};
      const {error:e}=await db.from("admin_reviews").update(patch).eq("id",r.id);
      if(e){setDbError("Could not update review: "+e.message);return;}
      const updated={...r,...patch};
      setDetailRow(updated);
      setReviews(prev=>prev.map(x=>x.id===r.id?updated:x));
      setToast(`${r.program_name} review updated with current actuals`);
    }
    const pillarMeta={1:{label:"Fiscal Sustainability",color:"#5C462B",req:true},2:{label:"Data & Accountability",color:"#5C462B",req:true},3:{label:"Community Impact",color:"#00A9CE",req:false},4:{label:"Space Optimization",color:"#990066",req:false},5:{label:"Innovation",color:"#D4850A",req:false}};
    const history=reviewHistory(r.program_name).filter(h=>h.id!==r.id);
    const Row=({k,v})=>v!=null&&v!==""&&v!==false?(<div className="flex justify-between py-1 border-b border-slate-50"><span className="text-slate-700 text-xs">{k}</span><span className="font-semibold text-slate-800 text-xs text-right max-w-48">{String(v)}</span></div>):null;
    const Note=({label,val,color="#64748b"})=>val?(<div className="mt-2 p-2.5 rounded-lg bg-slate-50 text-xs text-slate-700"><span className="font-bold" style={{color}}>{label}: </span>{val}</div>):null;
    const SCP=({s,c})=>(s||c)?(
      <div className="grid grid-cols-2 gap-2 mt-2">
        {s&&<div className="p-2.5 rounded-lg bg-green-50 text-xs"><span className="font-bold text-green-700">Strengths: </span>{s}</div>}
        {c&&<div className="p-2.5 rounded-lg  text-xs"><span className="font-bold font-bold">Concerns: </span>{c}</div>}
      </div>
    ):null;

    return(
      <div>
        <button onClick={()=>setView("list")} className="flex items-center gap-2 text-sm text-slate-700 hover:text-slate-800 mb-5">← All reviews</button>
        <div className="bg-white rounded border border-slate-100 shadow-sm overflow-hidden">
          {/* Header */}
          <div className="px-6 py-5" style={{background:"#00A9CE"}}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xl font-black text-white">{r.program_name}</div>
                <div className="text-sm opacity-70 text-white mt-1">
                  {r.supervisor}{r.area?` · ${r.area}`:""} · {r.season} FY {r.fy} · Reviewed {r.review_date}
                </div>
                {r.target_age&&<div className="text-xs opacity-60 text-white mt-0.5">Target: {r.target_age}</div>}
              </div>
              <div className="text-right shrink-0">
                <span className="inline-block px-3 py-1.5 rounded-lg text-sm font-bold text-white mb-1" style={{background:dcColor[r.decision]||"#64748b"}}>{r.decision}</span>
                {r.is_quarterly&&r.review_quarter&&<div className="text-xs font-bold text-white mt-0.5">{r.review_quarter} progress check-in</div>}
                {r.seasons_offered&&<div className="text-xs opacity-60 text-white">{r.seasons_offered} seasons offered</div>}
                <div className="flex gap-2 justify-end mt-2">
                  {liveProg&&onOpenProgram&&(
                    <button type="button" onClick={()=>onOpenProgram(liveProg)} className="text-xs font-bold px-2.5 py-1 rounded" style={{background:"rgba(255,255,255,0.9)",color:"#007A99",border:"none",cursor:"pointer"}}>Open program →</button>
                  )}
                  <button type="button" onClick={()=>startEdit(r)} className="text-xs font-bold px-2.5 py-1 rounded" style={{background:"rgba(255,255,255,0.2)",color:"#fff",border:"1px solid rgba(255,255,255,0.5)",cursor:"pointer"}}>✏ Edit</button>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-4">
              {[1,2,3,4,5].map(n=>{
                const m=pillarMeta[n]; const met=pMet.includes(String(n));
                return <span key={n} className="text-xs font-bold px-2 py-1 rounded-full" style={{background:met?m.color:"rgba(255,255,255,0.1)",color:"white",opacity:met?1:0.45}}>{met?"✓":"○"} {m.label}{m.req?" ★":""}</span>;
              })}
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* Live program figures vs what this review saved */}
            {live&&(
              <div className="rounded-lg border px-4 py-3 text-xs" style={{background:liveDiffers?"#FEF4DC":"#EEF5E0",borderColor:liveDiffers?"rgba(138,94,0,0.25)":"#C0DD97",color:liveDiffers?"#8A5E00":"#4A6B00"}}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="font-bold">{liveDiffers?"⚠ Program record now differs from this review":"✓ Matches the program record"}</span>
                  <span>{liveProg.season||""} FY {toFY(liveProg.year)}{liveProg.is_umbrella?" · umbrella":""}</span>
                  <span>Revenue <b>{dollar(live.revenue)}</b>{liveDiffers&&r.revenue?` (saved ${dollar(r.revenue)})`:""}</span>
                  <span>Cost <b>{dollar(live.cost)}</b>{liveDiffers&&r.direct_costs?` (saved ${dollar(r.direct_costs)})`:""}</span>
                  <span>CR <b>{live.cr}%</b>{liveDiffers&&r.cost_recovery?` (saved ${r.cost_recovery}%)`:""}</span>
                  {live.fill!=null&&<span>Fill <b>{live.fill}%</b></span>}
                  {liveDiffers&&canRefresh&&(
                    <button type="button" onClick={refreshFromProgram} className="ml-auto text-xs font-bold px-3 py-1.5 rounded text-white" style={{background:"#00A9CE",border:"none",cursor:"pointer"}}>Update review with current actuals</button>
                  )}
                </div>
                {liveDiffers&&<div className="mt-1 opacity-80">The numbers saved with this review were captured when it was written.  Updating replaces revenue, cost, CR, fill and enrollment with the program record as it stands now.  Decision, notes and pillars are not touched.</div>}
              </div>
            )}
            {r.is_quarterly&&(
              <div className="rounded-lg border border-slate-200 px-4 py-3 text-xs text-slate-700" style={{background:"#f8fafc"}}>
                Progress check-in: these are the period figures entered by hand for {r.review_quarter||"the quarter"}.  They are kept as written and are not refreshed from the program record.
              </div>
            )}
            {/* Success metrics scorecard — the four tests from the 110% plan */}
            {(()=>{
              const svc=liveProg?.service_category||"";
              const tgt=svc?getSvcTarget(svc,(parseFloat(r.cost_recovery)||0)/100):null;
              const fill=parseFloat(r.fill_rate)||0, pfill=parseFloat(r.prior_fill_rate)||0;
              const nps=r.nps!==""&&r.nps!=null?parseFloat(r.nps):null;
              const pillars=(r.pillars_met||"").split(",").filter(Boolean).length;
              const tests=[
                {label:"Financial viability",test:tgt?(tgt.onTarget?"pass":"fail"):"na",why:tgt?`CR ${r.cost_recovery||0}% vs ${tgt.label}`:"No service category target"},
                {label:"Operational efficiency",test:fill>=75?"pass":(pfill>0&&fill-pfill>=10?"pass":(fill>0?"fail":"na")),why:fill>0?`Fill ${fill}%${pfill>0?` (prior ${pfill}%)`:""} · passes at 75% or +10 pts`:"No fill rate"},
                {label:"Satisfaction",test:nps==null?"na":(nps>=50?"pass":"fail"),why:nps==null?"No NPS recorded":`NPS ${nps} · passes at 50`},
                {label:"Impact",test:(r.community_benefit&&r.documented_need)||pillars>=3?"pass":"fail",why:`${pillars}/5 pillars${r.community_benefit?" · benefit documented":""}${r.documented_need?" · need documented":""}`},
              ];
              const col={pass:"#4A6B00",fail:"#E35205",na:"#A09080"};
              const bg={pass:"#EEF5E0",fail:"#FDF0E6",na:"#F5F3EE"};
              return (
                <div>
                  <div className="text-xs font-bold uppercase tracking-widest text-slate-700 mb-2">Success metrics (110% plan)</div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {tests.map(t=>(
                      <div key={t.label} className="rounded-lg p-2.5 border" style={{background:bg[t.test],borderColor:col[t.test]+"33"}}>
                        <div className="text-xs font-bold" style={{color:col[t.test]}}>{t.test==="pass"?"✓":t.test==="fail"?"✗":"–"} {t.label}</div>
                        <div className="text-xs text-slate-600 mt-0.5">{t.why}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Key metrics row */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                {label:"Fill Rate",cur:r.fill_rate,prior:r.prior_fill_rate,suffix:"%"},
                {label:"Cost Recovery",cur:r.cost_recovery,prior:r.prior_cr,suffix:"%"},
                {label:"Enrollment",cur:r.enrollment?`${r.enrollment}/${r.capacity}`:"—",prior:null},
                {label:"Seasons Below Threshold",cur:r.seasons_below_threshold||0,prior:null,alert:r.seasons_below_threshold>=2},
              ].map(m=>(
                <div key={m.label} className="rounded-lg bg-slate-50 border border-slate-100 p-3">
                  <div className="text-xs text-slate-700 mb-1">{m.label}</div>
                  <div className="text-lg font-black" style={{color:m.alert?"#E35205":"#00A9CE"}}>{m.cur}</div>
                  {m.prior!=null&&m.prior!=""&&(
                    <div className="text-xs text-slate-700">
                      Prior: {m.prior}{m.suffix}
                      <span style={{color:(m.cur-m.prior)>=0?"#84BD00":"#E35205",marginLeft:"4px"}}>
                        {(m.cur-m.prior)>=0?"▲":"▼"}{Math.abs(m.cur-m.prior).toFixed(0)}pp
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              {/* Financial */}
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-slate-700 mb-2">💰 Financial</div>
                <Row k="Revenue" v={r.revenue?`$${Number(r.revenue).toLocaleString()}`:null}/>
                <Row k="Total Program Cost" v={r.direct_costs?`$${Number(r.direct_costs).toLocaleString()}`:null}/>
                <Row k="Cost Recovery" v={r.cost_recovery?`${r.cost_recovery}%`:null}/>
                <Row k="Prior CR" v={r.prior_cr?`${r.prior_cr}%`:null}/>
                <Row k="Classification" v={r.classification}/>
                <Row k="Financial Acceptable?" v={r.fs_acceptable?"Yes":"No — Redesign Required"}/>
                {r.cr_action&&<Row k="CR Action" v={r.cr_action}/>}
                <SCP s={r.fs_strengths} c={r.fs_concerns}/>
                <Note label="Notes" val={r.fs_notes}/>
              </div>
              {/* Data */}
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-slate-700 mb-2">📊 Data</div>
                <Row k="Fill Rate" v={r.fill_rate?`${r.fill_rate}%`:null}/>
                <Row k="Prior Fill Rate" v={r.prior_fill_rate?`${r.prior_fill_rate}%`:null}/>
                <Row k="NPS" v={r.nps}/>
                <Row k="Trend" v={r.trend}/>
                <Row k="Seasons Below Threshold" v={r.seasons_below_threshold}/>
                {r.review_action&&<Row k="Review Action" v={r.review_action}/>}
                <SCP s={r.da_strengths} c={r.da_concerns}/>
                <Note label="Notes" val={r.da_notes}/>
              </div>
              {/* Community */}
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-slate-700 mb-2">🤝 Community</div>
                <Row k="Enrollment / Capacity" v={r.enrollment?`${r.enrollment} / ${r.capacity}`:"—"}/>
                <Row k="Waitlist" v={r.waitlist||0}/>
                <Row k="Participant Trend" v={r.retention_trend}/>
                <Row k="Target Age Group" v={r.target_age}/>
                <Row k="Clear Audience?" v={r.clear_audience?"Yes":"No"}/>
                <Row k="Community Benefit Documented?" v={r.community_benefit?"Yes":"No"}/>
                <Row k="Documented Community Need?" v={r.documented_need?"Yes":"No"}/>
                <SCP s={r.ci_strengths} c={r.ci_concerns}/>
                <Note label="Notes" val={r.ci_notes}/>
              </div>
              {/* Space + Innovation */}
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-slate-700 mb-2">🏢 Space & Innovation</div>
                <Row k="Prime Time Use" v={r.prime_time_use}/>
                <Row k="Time/Location Improvable?" v={r.time_improvable?"Yes":"No"}/>
                <Row k="Staff Ratio Appropriate?" v={r.ratio_appropriate?"Yes":"No"}/>
                <Row k="Day / Time" v={r.scheduling_changes||null}/>
                <Note label="Facility Barriers" val={r.facility_barriers}/>
                <Note label="Space Notes" val={r.space_notes}/>
                <div className="mt-3"/>
                <Row k="Is Pilot?" v={r.is_pilot?"Yes":"No"}/>
                {r.is_pilot&&<>
                  <Row k="Pilot Goal" v={r.pilot_goal||null}/>
                  <Row k="Met Enrollment?" v={r.met_enrollment?"Yes":"No"}/>
                  <Row k="Met Financial?" v={r.met_financial?"Yes":"No"}/>
                </>}
                <Note label="Adaptations Made" val={r.adaptation_made}/>
                <Note label="Future Potential" val={r.future_potential}/>
                <Note label="Innovation Notes" val={r.innovation_notes}/>
              </div>
            </div>

            {/* Decision + Action items */}
            <div className="rounded border border-slate-100 overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between" style={{background:dcColor[r.decision]||"#64748b"}}>
                <span className="font-bold text-white">Decision: {r.decision}</span>
                {r.next_review&&<span className="text-xs text-white opacity-80">Next review: {r.next_review}</span>}
              </div>
              {r.decision_reason&&<div className="px-4 py-3 text-sm text-slate-700 border-b border-slate-50"><span className="font-semibold text-slate-800">Reason: </span>{r.decision_reason}</div>}
              {r.gap_actions&&(
                <div className="px-4 py-3 text-sm text-slate-700 border-b border-slate-50">
                  <span className="font-semibold text-slate-800">Gap actions: </span>
                  {GAP_ACTIONS.filter(g=>(r.gap_actions||"").split(",").includes(g.id)).map(g=>(
                    <span key={g.id} className="inline-block text-xs font-bold px-2 py-0.5 rounded mr-1.5 mb-1" style={{background:"#E6F6FB",color:"#007A99"}}>{g.label}</span>
                  ))}
                </div>
              )}
              {r.action_items&&<div className="px-4 py-3 text-sm text-slate-700"><span className="font-semibold text-slate-800">Action Items: </span>{r.action_items}</div>}
            </div>

            {/* History */}
            {history.length>0&&(
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-slate-700 mb-3">Review History — {r.program_name}</div>
                <div className="space-y-2">
                  {history.slice(0,5).map((h,i)=>(
                    <div key={i} className="flex items-center gap-3 p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs">
                      <span className="px-2 py-0.5 rounded font-bold text-white" style={{background:dcColor[h.decision]||"#64748b"}}>{h.decision}</span>
                      <span className="text-slate-700">{h.season} {h.fy}</span>
                      <span className="text-slate-700">Fill: <span className="font-bold">{h.fill_rate||0}%</span></span>
                      <span className="text-slate-700">CR: <span className="font-bold">{h.cost_recovery||0}%</span></span>
                      <span className="text-slate-700 ml-auto">{h.review_date}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="px-6 pb-6 flex gap-3 border-t border-slate-100 pt-4">
            <button onClick={()=>startEdit(r)} className="px-4 py-2 text-sm font-bold rounded-lg text-white" style={{background:"#00A9CE"}}>✏ Edit</button>
            <button onClick={()=>setView("list")} className="px-4 py-2 text-sm rounded-lg border border-slate-200 text-slate-700">Close</button>
          </div>
        </div>
      </div>
    );
  }

  // ── FORM VIEW ─────────────────────────────────────────────────────────────
  const prior=priorSeasonData(form.program_name,form.season,form.fy);
  const hist=reviewHistory(form.program_name).filter(r=>!editRow||r.id!==editRow.id);

  return(
    <div>
      <button onClick={()=>{setView("list");setActiveStep(0);setMatchedProgram(null);}} className="flex items-center gap-2 text-sm text-slate-700 hover:text-slate-800 mb-5">← All reviews</button>
      <div className="mb-5 flex items-start justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-bold font-semibold text-lg">{editRow?"Edit Review":reviewMode==="quick"?"⚡ Quick Review":"New Program Review"}</h2>
          <p className="text-sm text-slate-700 mt-0.5">
            {reviewMode==="quick"
              ? "Essential fields only — saves automatically as you go"
              : "Complete all sections, then submit"}
          </p>
        </div>
        {!editRow&&(
          <button onClick={()=>setReviewMode(m=>m==="quick"?"full":"quick")}
            className="text-xs px-3 py-1.5 rounded-lg border font-semibold transition"
            style={reviewMode==="quick"
              ?{background:"#00A9CE",color:"white",borderColor:"#00A9CE"}
              :{background:"#FEF4DC",color:"#8A5E00",borderColor:"#FAD679"}}>
            {reviewMode==="quick"?"Switch to Full Review →":"⚡ Switch to Quick Review"}
          </button>
        )}
      </div>

      {/* Step nav — full mode only */}
      {reviewMode==="full"&&(
      <div className="flex gap-1 mb-5 overflow-x-auto pb-1">
        {STEPS.map((st,i)=>{
          const done=i<activeStep; const active=i===activeStep;
          return(
            <button key={i} onClick={()=>setActiveStep(i)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0"
              style={active?{background:"#00A9CE",color:"white"}:done?{background:"#EEF5E0",color:"#4A6B00"}:{background:"#f1f5f9",color:"#94a3b8"}}>
              <span>{done?"✓":st.icon}</span>{st.label}
            </button>
          );
        })}
      </div>
      )}

      {/* Live pillar bar — full mode only */}
      {reviewMode==="full"&&<div className="bg-white rounded border border-slate-100 shadow-sm p-4 mb-5">
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-bold text-slate-700 uppercase tracking-widest">Pillar Score</div>
          <div className={`text-sm font-bold ${overallPass?"text-green-600":"text-red-500"}`}>
            {metCount}/5 — {overallPass?"✓ Passes":"✗ Needs 3+ pillars incl. both required"}
          </div>
        </div>
        <div className="flex gap-1.5">
          {pillars.map(p=>(
            <div key={p.n} className="flex-1 text-center">
              <div className="h-2 rounded-full mb-1 transition-all" style={{background:p.met?p.color:"#e2e8f0"}}/>
              <div style={{fontSize:"9px",color:p.met?p.color:"#94a3b8"}}>{p.n}{p.required?"★":""}</div>
            </div>
          ))}
        </div>
      </div>
      }

      {/* ── QUICK REVIEW FORM ── */}
      {reviewMode==="quick"&&(
        <div className="bg-white rounded border border-slate-100 shadow-sm p-6 space-y-5">
          <div className="rounded-lg  border border-amber-100 px-4 py-3 text-xs font-bold">
            <span className="font-bold">Quick Review</span> — fill in what you know and hit Next to auto-save. You can come back and add more detail anytime.
          </div>
          {matchedProgram&&onOpenProgram&&(
            <div className="flex items-center gap-2 flex-wrap rounded px-3 py-2 text-xs" style={{background:"#F8F6F2",border:"1px solid rgba(92,70,43,0.12)"}}>
              <span className="font-bold text-slate-800">{matchedProgram.name}</span>
              <span className="text-slate-500">{[matchedProgram.season,`FY ${toFY(matchedProgram.year)}`].filter(Boolean).join(" · ")}</span>
              <button type="button" onClick={()=>onOpenProgram(matchedProgram)} className="ml-auto font-bold px-2.5 py-1 rounded shrink-0" style={{background:"#E6F6FB",color:"#007A99",border:"1px solid rgba(0,169,206,0.35)",cursor:"pointer"}}>Open program →</button>
            </div>
          )}
          {/* Program Info */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Program Name <span className="text-red-400">*</span></label>
              <input value={form.program_name} onChange={e=>handleProgramName(e.target.value)}
                list="program-list-q" className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2"/>
              <datalist id="program-list-q">
                {(()=>{
                  const fy=form.fy||ADMIN_CUR;
                  const yr=fy.slice(-2);
                  const fyProgs=(programs||[]).filter(p=>!p.is_archived&&!p.is_deleted&&(p.year===fy||p.year?.slice(-2)===yr));
                  const seen=new Set();
                  return fyProgs.map(p=>p.name?.trim()).filter(n=>{if(!n)return false;const k=n.toLowerCase();if(seen.has(k))return false;seen.add(k);return true;}).sort().map(n=><option key={n} value={n}/>);
                })()}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Supervisor</label>
              <input value={form.supervisor} onChange={e=>s("supervisor",e.target.value)} className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2"/>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Season</label>
              <select value={form.season} onChange={e=>s("season",e.target.value)} className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
                {seasonOptions(form.season).map(o=><option key={o}>{o}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Fiscal Year</label>
              <select value={form.fy} onChange={e=>s("fy",e.target.value)} className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
                {ADMIN_FYS.map(f=><option key={f}>{f}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Fill Rate (%)</label>
              <input type="number" value={form.fill_rate} onChange={e=>s("fill_rate",e.target.value)} className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2" style={{MozAppearance:"textfield"}} placeholder="e.g. 72"/>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Cost Recovery (%)</label>
              <input type="number" value={form.cost_recovery} onChange={e=>s("cost_recovery",e.target.value)} className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2" style={{MozAppearance:"textfield"}} placeholder="e.g. 105"/>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Trend</label>
              <select value={form.trend} onChange={e=>s("trend",e.target.value)} className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
                {["Growing","Stable","Declining","New"].map(o=><option key={o}>{o}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Decision</label>
              <select value={form.decision} onChange={e=>s("decision",e.target.value)} className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
                {DECISIONS.map(d=><option key={d}>{d}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Notes / Action Items</label>
            <textarea value={form.action_items} onChange={e=>s("action_items",e.target.value)} rows={3}
              placeholder="Key observations, next steps…"
              className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 resize-none"/>
          </div>
          {autoSaving&&<div className="text-xs text-slate-700 italic">Saving…</div>}
          <div className="flex justify-between pt-2 border-t border-slate-100">
            <button onClick={()=>{setView("list");setActiveStep(0);setMatchedProgram(null);}} className="px-4 py-2 text-sm rounded-lg border border-slate-200 text-slate-700">← Back</button>
            <button onClick={async()=>{await autoSave();setFyFilter("all");setDecFilter("all");setSearch("");await load();setView("list");setActiveStep(0);setMatchedProgram(null);}}
              className="px-5 py-2 text-sm font-bold rounded-lg text-white" style={{background:"#00A9CE"}}>
              Save & Close
            </button>
          </div>
        </div>
      )}

      {reviewMode==="full"&&<div className="bg-white rounded border border-slate-100 shadow-sm p-6 space-y-5">

        {/* Program strip: which program this review is about, with a way to open it from any step */}
        {matchedProgram&&activeStep>0&&(
          <div className="flex items-center gap-2 flex-wrap rounded px-3 py-2 text-xs" style={{background:"#F8F6F2",border:"1px solid rgba(92,70,43,0.12)"}}>
            <span className="font-bold text-slate-800">{matchedProgram.name}</span>
            <span className="text-slate-500">{[matchedProgram.season,`FY ${toFY(matchedProgram.year)}`,matchedProgram.staff_name].filter(Boolean).join(" · ")}</span>
            {onOpenProgram&&<button type="button" onClick={()=>onOpenProgram(matchedProgram)} className="ml-auto font-bold px-2.5 py-1 rounded shrink-0" style={{background:"#E6F6FB",color:"#007A99",border:"1px solid rgba(0,169,206,0.35)",cursor:"pointer"}} title="Open the program record.  Your review stays where it is; use Back to review to return.">Open program →</button>}
          </div>
        )}

        {/* ── STEP 0: Program Info ── */}
        {activeStep===0&&(
          <>
            <div className="text-sm font-bold text-slate-800 border-b border-slate-100 pb-2">📋 Program Information</div>

            {/* Program name with auto-match */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Program Name <span className="text-red-400">*</span></label>
              <input value={form.program_name} onChange={e=>handleProgramName(e.target.value)}
                list="program-list" className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2"/>
              <datalist id="program-list">
                {(()=>{
                  const fy=form.fy||ADMIN_CUR;
                  const yr=fy.slice(-2);
                  const fyProgs=(programs||[]).filter(p=>!p.is_archived&&!p.is_deleted&&(p.year===fy||p.year?.slice(-2)===yr));
                  const seen=new Set();
                  return fyProgs.map(p=>p.name?.trim()).filter(n=>{if(!n)return false;const k=n.toLowerCase();if(seen.has(k))return false;seen.add(k);return true;}).sort().map(n=><option key={n} value={n}/>);
                })()}
              </datalist>
              {matchedProgram&&(()=>{
                const mk=calcKPIs(matchedProgram);
                const actCR=calcCR(matchedProgram,"act_");
                const src=withUmbrellaActuals(matchedProgram);
                const usedSessions=matchedProgram.is_umbrella&&src!==matchedProgram&&(src.act_enrollment!==matchedProgram.act_enrollment||src.act_revenue!==matchedProgram.act_revenue);
                const noActuals=actCR.total<=0&&actCR.revenue<=0;
                return(
                  <div className="mt-1.5 px-3 py-2 rounded-lg bg-blue-50 border border-blue-100 text-xs text-blue-700 space-y-1">
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 items-center">
                      <span className="font-bold">✓ Matched {matchedProgram.season||""} FY {toFY(matchedProgram.year)}{matchedProgram.staff_name?` · ${matchedProgram.staff_name}`:""} —</span>
                      <span>Fill: <b>{Math.round((mk.fillRate||0)*100)}%</b></span>
                      <span>CR: <b>{Math.round((mk.costRecovery||0)*100)}%</b></span>
                      <span>Revenue: <b>{dollar(actCR.revenue)}</b></span>
                      <span>Total Program Cost: <b>{dollar(Math.round(actCR.total))}</b></span>
                      {src.act_enrollment>0&&<span>Enrolled: <b>{src.act_enrollment}/{src.act_capacity||"—"}</b></span>}
                      {!form.is_quarterly&&<span className="text-blue-500">All fields pre-filled ↓</span>}{form.is_quarterly&&<span className="text-blue-500">Pre-filled from the program's actuals to date; change any figure to this quarter's if it differs ↓</span>}
                      {onOpenProgram&&<button type="button" onClick={()=>onOpenProgram(matchedProgram)} className="font-bold underline" style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer"}} title="Open the program record.  Your review stays where it is; use Back to review to return.">Open program →</button>}
                    </div>
                    {usedSessions&&<div className="text-blue-600">Umbrella program with no actuals of its own — numbers above are rolled up from its individual classes/sessions.</div>}
                    {noActuals&&<div className="font-semibold" style={{color:"#8A5E00"}}>⚠ This record has no actuals entered yet.  Revenue and cost below will be blank until the Actuals tab is filled in on the program.</div>}
                  </div>
                );
              })()}
              {!matchedProgram&&form.program_name&&form.program_name.length>2&&(
                <div className="mt-1.5 px-3 py-2 rounded-lg text-xs" style={{background:"#FEF4DC",border:"1px solid rgba(138,94,0,0.2)",color:"#8A5E00"}}>
                  No program record found for "{form.program_name}" in {form.season||"any season"}, FY {form.fy||ADMIN_CUR}.  Check the spelling, season and fiscal year, or enter the figures by hand.
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {inp("Supervisor","supervisor","text",null,true)}
              {inp("Program Area","area",null,[""].concat(AREAS))}
              {inp("Season","season",null,seasonOptions(form.season).filter(Boolean))}
              {inp("Fiscal Year","fy",null,ADMIN_FYS)}
              {inp("Review Date","review_date","date")}
              {inp("Classification","classification",null,CLASSIFICATIONS)}
              {inp("Target Age Group","target_age",null,AGE_GROUPS)}
              {inp("Seasons Offered (total)","seasons_offered","number","",false,"How many seasons has this program run in total?")}
            </div>

            {/* Progress check-in toggle — available for any program */}
            {(
              <div className="rounded-lg border border-slate-200 p-4 space-y-3" style={{background:"#f8fafc"}}>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={!!form.is_quarterly} onChange={e=>{s("is_quarterly",e.target.checked); if(e.target.checked&&form.program_name) setTimeout(()=>handleProgramName(form.program_name,form.fy,form.season),0);}} className="w-4 h-4"/>
                  <span className="text-sm font-semibold text-slate-800">This is a progress check-in</span>
                  <span className="text-xs text-slate-500">(quarterly or ongoing — not a full annual review)</span>
                </label>
                {form.is_quarterly&&(
                  <div className="space-y-3 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Review Quarter</label>
                      <select value={form.review_quarter||""} onChange={e=>s("review_quarter",e.target.value)}
                        className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
                        <option value="">Select quarter...</option>
                        <option value="QA">QA (May–Jul)</option>
                        <option value="QB">QB (Aug–Oct)</option>
                        <option value="QC">QC (Nov–Jan)</option>
                        <option value="QD">QD (Feb–Apr)</option>
                      </select>
                    </div>
                    <div className="rounded bg-blue-50 border border-blue-100 px-3 py-2 text-xs text-blue-700">
                      On the next step, enter revenue and total costs <strong>for this period only</strong>.  CR will be calculated from those numbers.  You do not need to update the program's actuals in the Programs tab.
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Prior season snapshot if available */}
            {prior&&(
              <div className="rounded-lg bg-slate-50 border border-slate-100 p-4">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-widest mb-2">Prior Season Data — {prior.fy}</div>
                <div className="flex gap-6 text-sm">
                  <div><span className="text-slate-700">Fill Rate: </span><span className="font-bold text-slate-800">{prior.fill_rate}%</span></div>
                  <div><span className="text-slate-700">Cost Recovery: </span><span className="font-bold text-slate-800">{prior.cost_recovery}%</span></div>
                  {prior.enrollment&&<div><span className="text-slate-700">Enrollment: </span><span className="font-bold text-slate-800">{prior.enrollment}</span></div>}
                </div>
              </div>
            )}

            {/* Review history */}
            {hist.length>0&&(
              <div className="rounded-lg border border-slate-100 overflow-hidden">
                <div className="px-4 py-2 bg-slate-50 text-xs font-bold text-slate-700 uppercase tracking-widest">Past Reviews — {form.program_name||"this program"}</div>
                {hist.slice(0,3).map((h,i)=>(
                  <div key={i} className="px-4 py-2.5 border-t border-slate-50 flex items-center gap-3 text-xs">
                    <span className="px-2 py-0.5 rounded font-bold text-white" style={{background:dcColor[h.decision]||"#64748b"}}>{h.decision}</span>
                    <span className="text-slate-700">{h.season} {h.fy}</span>
                    <span>Fill: <b>{h.fill_rate||0}%</b></span>
                    <span>CR: <b>{h.cost_recovery||0}%</b></span>
                    {h.action_items&&<span className="text-slate-700 truncate ml-2">→ {h.action_items}</span>}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ── STEP 1: Financial ── */}
        {activeStep===1&&(
          <>
            <div className="text-sm font-bold text-slate-800 border-b border-slate-100 pb-2">💰 Financial Stewardship <span className="text-xs font-normal text-red-500 ml-2">Required Pillar</span></div>
            {/* Program record check: what the program record says right now vs what this review holds */}
            {matchedProgram&&(()=>{
              const pf=programFigures(matchedProgram);
              const f={revenue:Math.round(parseFloat(form.revenue)||0),total:Math.round(parseFloat(form.direct_costs)||0),crPct:Math.round(parseFloat(form.cost_recovery)||0),enrollment:parseInt(form.enrollment)||0,capacity:parseInt(form.capacity)||0};
              const cells=[["Revenue","revenue",v=>"$"+v.toLocaleString()],["Total program cost","total",v=>"$"+v.toLocaleString()],["Cost recovery","crPct",v=>v+"%"],["Enrollment","enrollment",v=>String(v)],["Capacity","capacity",v=>String(v)]];
              const diffs=cells.filter(([,k])=>pf[k]!==f[k]);
              const tone=!pf.hasData?{bg:"#F8FAFC",bd:"#E2E8F0",fg:"#475569"}:diffs.length?{bg:"#FFF8E6",bd:"#F6D58A",fg:"#8A5E00"}:{bg:"#EEF5E0",bd:"#C7DE9B",fg:"#4A6B00"};
              return (
                <div className="rounded-lg p-3 space-y-2" style={{background:tone.bg,border:"1px solid "+tone.bd}}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="text-xs font-bold uppercase tracking-widest" style={{color:tone.fg}}>Program record · {matchedProgram.name} · {matchedProgram.season} FY {toFY(matchedProgram.year)}</div>
                    <div className="text-xs ml-auto font-semibold" style={{color:tone.fg}}>
                      {!pf.hasData?"No actuals on the program record yet.  Enter this period's figures by hand.":
                       diffs.length?"This review's figures differ from the program record":"✓ This review matches the program record"}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {cells.map(([label,k,fmt])=>{
                      const differs=pf.hasData&&pf[k]!==f[k];
                      return (
                        <div key={k} className="rounded bg-white px-3 py-2" style={{border:"1px solid "+(differs?tone.bd:"#E2E8F0")}}>
                          <div className="text-xs text-slate-500">{label}</div>
                          <div className="text-sm font-bold text-slate-800">{fmt(pf[k])}</div>
                          {differs&&<div className="text-xs" style={{color:tone.fg}}>this review: {fmt(f[k])}</div>}
                        </div>
                      );
                    })}
                  </div>
                  {pf.hasData&&diffs.length>0&&(
                    <div className="flex items-center gap-3 flex-wrap">
                      <button type="button" onClick={applyProgramFigures} className="text-xs font-bold px-3 py-1.5 rounded text-white" style={{background:"#00A9CE",border:"none",cursor:"pointer"}}>Use program figures</button>
                      <span className="text-xs" style={{color:tone.fg}}>{form.is_quarterly?"The program record holds this year's actuals to date.  Keep your own figures only if this quarter's numbers are different on purpose.":"Full reviews should use the program record's figures."}</span>
                    </div>
                  )}
                </div>
              );
            })()}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {inp("Revenue ($)","revenue","number")}
              {/* Cost breakdown calculator — shown for progress check-ins */}
              {form.is_quarterly&&(
                <div className="col-span-2 sm:col-span-4 rounded-lg border border-blue-200 p-4 space-y-3" style={{background:"#F0F7FF"}}>
                  <div className="text-xs font-bold text-blue-800 uppercase tracking-widest mb-1">Cost Breakdown Calculator</div>
                  <div className="text-xs text-blue-700 mb-2">{matchedProgram?"Loaded from the program record's actuals to date.  Change a line only if this period's figures differ.  ":"Enter costs for this period.  "}Overhead ({Math.round(getFyConfig(reviewFyKey(form.fy)).adminOverhead*100)}%) and facility charges (${getFyConfig(reviewFyKey(form.fy)).facilityRate}/hr) are added automatically.</div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {[["Personnel ($)","personnel"],["Commodities ($)","commodities"],["Contractuals ($)","contractuals"],["Other Cost 1 ($)","other1"],["Other Cost 2 ($)","other2"]].map(([label,key])=>(
                      <div key={key} className="flex flex-col gap-1">
                        <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">{label}</label>
                        <input type="number" min={0} value={costCalc[key]} onChange={e=>updateCostCalc(key,e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300" placeholder="0"/>
                      </div>
                    ))}
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Facility Hours</label>
                      <input type="number" min={0} value={costCalc.facility_hours} onChange={e=>updateCostCalc("facility_hours",e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300" placeholder="0"/>
                      <span className="text-xs text-slate-500">${getFyConfig(reviewFyKey(form.fy)).facilityRate}/hr allocated</span>
                    </div>
                    {costCalc.ft_staff&&(
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">FT Staff Share ($)</label>
                        <input type="number" value={costCalc.ft_staff} readOnly
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"/>
                        <span className="text-xs text-slate-500">workload % from the program record</span>
                      </div>
                    )}
                  </div>
                  {/* Breakdown summary */}
                  {(()=>{
                    const t=costCalcTotals(costCalc,form.fy);
                    const direct=t.direct, overhead=Math.round(t.overhead), facility=t.facility, staff=Math.round(t.staff), total=Math.round(t.total);
                    const ovPct=Math.round(t.cfg.adminOverhead*100);
                    if(!total) return null;
                    const inSync=Math.round(parseFloat(form.direct_costs)||0)===total;
                    return (
                      <div className="rounded bg-white border border-blue-100 px-3 py-2 text-xs text-slate-700 flex flex-wrap gap-4 items-center mt-1">
                        <span>Direct: <b>${direct.toLocaleString()}</b></span>
                        <span>+ Overhead ({ovPct}%): <b>${overhead.toLocaleString()}</b></span>
                        {facility>0&&<span>+ Facility: <b>${facility.toLocaleString()}</b></span>}
                        {staff>0&&<span>+ FT staff: <b>${staff.toLocaleString()}</b></span>}
                        <span className="font-bold text-blue-800">= Total: ${total.toLocaleString()}</span>
                        {inSync
                          ?<span className="text-blue-600 text-xs ml-auto">↑ this is the Total Program Cost below</span>
                          :<button type="button" onClick={()=>pushCalcTotal(costCalc)} className="ml-auto text-xs font-bold px-2.5 py-1 rounded text-white" style={{background:"#00A9CE",border:"none",cursor:"pointer"}}>Use ${total.toLocaleString()} as Total Program Cost</button>}
                      </div>
                    );
                  })()}
                </div>
              )}
              {inp("Total Program Cost ($)","direct_costs","number")}
              {/* CR% — auto-calculated from revenue/costs, but manually overridable */}
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                  Cost Recovery (%)
                  {!crManual&&form.revenue&&form.direct_costs&&(
                    <span className="text-xs font-bold px-1.5 py-0.5 rounded" style={{background:"#E6F6FB",color:"#007A99"}}>auto</span>
                  )}
                  {crManual&&(
                    <button onClick={()=>{setCrManual(false);const rev=parseFloat(form.revenue)||0;const cost=parseFloat(form.direct_costs)||0;if(cost>0)s("cost_recovery",Math.round((rev/cost)*100));}}
                      className="text-xs font-bold px-1.5 py-0.5 rounded" style={{background:"#FEF4DC",color:"#8A5E00",border:"1px solid rgba(138,94,0,0.2)"}}>
                      reset to auto
                    </button>
                  )}
                </label>
                <input type="number" min={0} max={500}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-300"
                  value={form.cost_recovery||""}
                  onChange={e=>{setCrManual(true);s("cost_recovery",e.target.value);}}
                  placeholder="auto"
                />
              </div>
              {inp("Prior Season CR (%)","prior_cr","number","",false,"Last season's cost recovery for comparison")}
            </div>
            {form.revenue&&form.direct_costs&&(
              <div className="rounded-lg bg-slate-50 border border-slate-100 px-4 py-3 flex items-center gap-6 text-sm">
                <div><span className="text-slate-700">Net: </span>
                  <span className={`font-bold ${parseFloat(form.revenue)-parseFloat(form.direct_costs)>=0?"text-green-600":"text-red-600"}`}>
                    ${(parseFloat(form.revenue||0)-parseFloat(form.direct_costs||0)).toLocaleString()}
                  </span>
                </div>
                {form.prior_cr&&form.cost_recovery&&(
                  <div><span className="text-slate-700">CR Change: </span>{delta(form.cost_recovery,form.prior_cr)}</div>
                )}
              </div>
            )}
            <div className="space-y-2">
              {chk("Below 50% cost recovery?","below_50_cr","Requires redesign or documented intentional subsidy")}
              {form.below_50_cr&&inp("Required Action","cr_action",null,["Redesign required","Intentional Community subsidy (documented)"])}
              {chk("Financial performance is acceptable for this classification","fs_acceptable")}
            </div>
            {divider("Reflection")}
            {scPair("fs_strengths","fs_concerns")}
            {ta("Additional Notes","fs_notes",2,"Any context on revenue, cost drivers, pricing changes…")}
          </>
        )}

        {/* ── STEP 2: Data ── */}
        {activeStep===2&&(
          <>
            <div className="text-sm font-bold text-slate-800 border-b border-slate-100 pb-2">📊 Data & Accountability <span className="text-xs font-normal text-red-500 ml-2">Required Pillar</span></div>
            <div className="rounded-lg bg-blue-50 border border-blue-100 px-4 py-3 text-xs text-blue-700 mb-2">
              Leave any field blank if you don't have the data — it will not count against the review.
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {inp("Fill Rate (%)","fill_rate","number","",false,"Actual enrollment ÷ capacity")}
              {inp("Prior Season Fill (%)","prior_fill_rate","number","",false,"Last season for comparison")}
              {inp("NPS Score (0–100)","nps","number","",false,"Leave blank if not collected")}
            </div>

            {form.fill_rate&&form.prior_fill_rate&&(
              <div className="rounded-lg bg-slate-50 border border-slate-100 px-4 py-3 text-sm flex items-center gap-6">
                <div><span className="text-slate-700">Fill Change: </span>{delta(form.fill_rate,form.prior_fill_rate)}</div>
                {parseFloat(form.fill_rate)<60&&<span className="font-bold text-red-600">⚠ Below 60% threshold</span>}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {inp("Trend Direction","trend",null,TRENDS)}
              {inp("Seasons Below Threshold","seasons_below_threshold",null,WEAK_OPTS,"","Number of seasons below fill rate or cost recovery target")}
            </div>

            <div className="space-y-2">
              {chk("Fill rate is currently below 60%","below_60_fill")}
              {chk("Program needs additional review this season","needs_review","Triggers a required follow-up plan")}
              {form.needs_review&&inp("Follow-Up Action","review_action",null,["Redesign plan in progress","Sunset review scheduled","Schedule planning conversation"])}
            </div>

            {parseInt(form.seasons_below_threshold)>=2&&(
              <div className="rounded-lg  border border-amber-200 px-4 py-3 text-xs text-amber-800 font-medium">
                📋 {form.seasons_below_threshold} seasons below threshold — a follow-up plan is recommended per district policy.
              </div>
            )}

            {divider("Reflection")}
            {scPair("da_strengths","da_concerns")}
            {ta("Additional Notes","da_notes",2,"Enrollment context, data anomalies, known one-time factors…")}
          </>
        )}

        {/* ── STEP 3: Community ── */}
        {activeStep===3&&(
          <>
            <div className="text-sm font-bold text-slate-800 border-b border-slate-100 pb-2">🤝 Participation & Community Impact</div>
            <div className="rounded-lg bg-blue-50 border border-blue-100 px-4 py-3 text-xs text-blue-700 mb-2">
              Leave any field blank if you don't have the data — it will not count against the review.
            </div>
            <div className="grid grid-cols-3 gap-4">
              {inp("Enrollment","enrollment","number")}
              {inp("Capacity","capacity","number")}
              {inp("Waitlist","waitlist","number")}
            </div>
            {form.enrollment&&form.capacity&&(
              <div className="rounded-lg bg-slate-50 border border-slate-100 px-4 py-3 text-sm">
                <span className="text-slate-700">Fill: </span>
                <span className="font-bold text-slate-800">{Math.round((parseFloat(form.enrollment)/parseFloat(form.capacity))*100)}%</span>
                {parseFloat(form.waitlist)>0&&<span className="ml-4  font-semibold">{form.waitlist} on waitlist — expansion opportunity?</span>}
              </div>
            )}
            <div className="space-y-2">
              {chk("Clear target audience identified","clear_audience","Program has a defined population it serves")}
              {chk("Community benefit is documented","community_benefit","Evidence of value beyond enrollment numbers — feedback, outcomes, mission alignment")}
              {chk("Documented community need or request drives this program","documented_need","E.g. resident survey, staff observation, needs assessment, board direction")}
            </div>
            {divider("Reflection")}
            {scPair("ci_strengths","ci_concerns")}
            {ta("Additional Notes","ci_notes",2,"Participant feedback, demographic observations, community relationships…")}
          </>
        )}

        {/* ── STEP 4: Space ── */}
        {activeStep===4&&(
          <>
            <div className="text-sm font-bold text-slate-800 border-b border-slate-100 pb-2">🏢 Space & Operational Efficiency</div>
            <div className="rounded-lg bg-blue-50 border border-blue-100 px-4 py-3 text-xs text-blue-700 mb-2">
              Leave any field blank if you don't have the data.
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {inp("Prime Time Space Use","prime_time_use",null,PRIME)}
              {inp("Day / Time of Program","scheduling_changes","text","",false,"E.g. Tuesday evenings, Saturday mornings")}
            </div>
            <div className="space-y-2">
              {chk("Time or location could be improved","time_improvable","A different day, time, or facility could improve attendance or efficiency")}
              {chk("Participant-to-staff ratio is appropriate","ratio_appropriate","Ratio reflects actual enrollment — not just what was budgeted")}
            </div>
            {ta("Facility Barriers or Constraints","facility_barriers",2,"Any issues with space availability, setup time, equipment access, or scheduling conflicts…")}
            {ta("Space & Operations Notes","space_notes",2,"Scheduling opportunities, ratio adjustments, facility improvements that would help…")}

            <div className="text-sm font-bold text-slate-800 border-b border-slate-100 pb-2 pt-4">💡 Innovation & Responsiveness</div>
            <div className="space-y-2 mb-4">
              {chk("This is a new or pilot program","is_pilot","New offering within the last 2 seasons")}
              {chk("An adaptation or change was made this season","is_adaptation","Format, pricing, timing, instructor, or audience was intentionally adjusted")}
            </div>
            {form.is_pilot&&(
              <div className="space-y-4 p-4 rounded-lg bg-purple-50 border border-purple-100">
                <div className="text-xs font-bold text-purple-700 uppercase tracking-widest">Pilot Program Details</div>
                {ta("Pilot Goal","pilot_goal",2,"What was this pilot trying to achieve? What was the hypothesis?")}
                <div className="space-y-2">
                  {chk("Met enrollment expectations","met_enrollment")}
                  {chk("Met financial expectations","met_financial")}
                </div>
              </div>
            )}
            {ta("Adaptations Made This Season","adaptation_made",2,"What changed from the prior season — intentionally or in response to feedback? Leave blank if nothing changed.")}
            {ta("Future Potential","future_potential",2,"Is there an opportunity to grow, expand, or modify this program? Any emerging community interest worth exploring?")}
            {ta("Innovation Notes","innovation_notes",2,"Ideas, lessons learned, things you'd try differently…")}
          </>
        )}

        {/* ── STEP 5: Decision ── */}
        {activeStep===5&&(
          <>
            <div className="text-sm font-bold text-slate-800 border-b border-slate-100 pb-2">✅ Final Decision</div>

            {/* Pillar summary */}
            <div className="rounded-lg border border-slate-100 overflow-hidden">
              <div className="px-4 py-2 bg-slate-50 text-xs font-bold text-slate-700 uppercase tracking-widest">Pillar Summary</div>
              {pillars.map(p=>(
                <div key={p.n} className="flex items-center gap-3 px-4 py-2.5 border-t border-slate-50">
                  <span className="w-5 h-5 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                    style={{background:p.met?p.color:"#e2e8f0",color:p.met?"white":"#94a3b8"}}>{p.met?"✓":"○"}</span>
                  <span className="text-sm text-slate-700 flex-1">{p.label}</span>
                  {p.required&&<span className="text-xs text-red-500 font-semibold shrink-0">Required</span>}
                </div>
              ))}
              <div className="px-4 py-3 border-t" style={{background:overallPass?"#EEF5E0":"#FDF0E6"}}>
                <span className={`text-sm font-bold ${overallPass?"text-green-700":"text-red-600"}`}>
                  {overallPass?"✓ Meets 3-pillar minimum":"✗ Does not meet minimum — redesign or sunset recommended"}
                </span>
              </div>
            </div>

            {/* Decision buttons */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">Decision</label>
              <div className="grid grid-cols-3 gap-2">
                {DECISIONS.map(d=>(
                  <button key={d} onClick={()=>s("decision",d)}
                    className="py-2.5 px-3 rounded-lg text-xs font-bold border-2 transition"
                    style={form.decision===d?{background:dcColor[d],color:"white",borderColor:dcColor[d]}:{borderColor:"#e2e8f0",color:"#64748b"}}>
                    {d}
                  </button>
                ))}
              </div>
            </div>

            {/* Four season rule */}
            {(parseInt(form.seasons_below_threshold)||0)>=4&&form.decision!=="Sunset Review"&&(
              <div className="rounded-lg px-4 py-3 text-xs" style={{background:"#FEF4DC",border:"1px solid rgba(138,94,0,0.25)",color:"#8A5E00"}}>
                <b>Four seasons below threshold.</b>  Under the 110% gap process a program that has not reached its target after four consecutive seasons moves to Sunset Review unless the reason to keep it is written down in the decision rationale.
              </div>
            )}

            {/* Gap actions — 110% process.  Shown when the program is below its target or the decision is not Continue/Expand */}
            {(()=>{
              const svc=matchedProgram?.service_category||"";
              const tgt=svc?getSvcTarget(svc,(parseFloat(form.cost_recovery)||0)/100):null;
              const below=tgt?!tgt.onTarget&&!tgt.expectSubsidy:false;
              if(!below&&["Continue","Expand"].includes(form.decision)) return null;
              const selected=new Set((form.gap_actions||"").split(",").filter(Boolean));
              if(!form._showGap&&selected.size===0) return (
                <button type="button" onClick={()=>s("_showGap",true)} className="w-full text-left rounded-lg px-4 py-3 flex items-center gap-3"
                  style={{background:below?"#FBF4E6":"#E6F6FB",border:`1px solid ${below?"rgba(138,94,0,0.35)":"rgba(0,169,206,0.35)"}`,borderLeft:`4px solid ${below?"#E35205":"#00A9CE"}`,cursor:"pointer"}}>
                  <span className="text-lg">{below?"⚠":"🧭"}</span>
                  <span className="flex-1">
                    <span className="block text-sm font-bold" style={{color:below?"#8A5E00":"#007A99"}}>{below?`Below the ${tgt.label} target: pick the gap actions this review commits to`:"Gap actions: what will change to get this program where it needs to be"}</span>
                    <span className="block text-xs text-slate-600">{below?`Cost recovery is ${form.cost_recovery||0}%.  `:""}Six steps in the order the 110% process tries them.  Click to open and check the ones you will do.</span>
                  </span>
                  <span className="text-xs font-bold px-2.5 py-1 rounded text-white" style={{background:below?"#E35205":"#00A9CE"}}>Open ▸</span>
                </button>
              );
              return (
                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-100" style={{background:"#E6F6FB",borderLeft:"3px solid #00A9CE"}}>
                    <div className="text-xs font-bold uppercase" style={{letterSpacing:"0.10em",color:"#007A99"}}>Gap actions</div>
                    <div className="text-xs text-slate-500 mt-0.5">{below?`Cost recovery ${form.cost_recovery||0}% is below the ${tgt.label} target.  `:""}Work the steps in order and check the ones this review commits to.  They save with the review.</div>
                  </div>
                  <div className="divide-y divide-slate-50">
                    {GAP_ACTIONS.map(g=>(
                      <label key={g.id} className="flex items-start gap-3 px-4 py-2.5 cursor-pointer hover:bg-gray-50">
                        <input type="checkbox" className="mt-0.5 shrink-0" checked={selected.has(g.id)}
                          onChange={e=>{const next=new Set(selected);e.target.checked?next.add(g.id):next.delete(g.id);s("gap_actions",[...next].join(","));}}/>
                        <div>
                          <div className="text-sm font-semibold text-slate-700">{g.label}</div>
                          <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">{g.detail}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Redesign suggestions — shown when decision = Redesign */}
            {["Redesign","Adjust","Pilot Again","Sunset Review"].includes(form.decision)&&(()=>{
              const suggestions=getRedesignSuggestions(
                form.program_type||matchedProgram?.ant_program_type||"",
                form.fill_rate||0,
                form.cost_recovery||0,
                form.area||"",
                form.decision
              );
              const selected=new Set((form.redesign_strategies||"").split(",").filter(Boolean));
              return suggestions.length>0?(
                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-100" style={{background:"#FDF0E6",borderLeft:"3px solid #E35205"}}>
                    <div className="text-xs font-bold uppercase" style={{letterSpacing:"0.10em",color:"#E35205"}}>{form.decision==="Adjust"?"Adjustment Ideas":form.decision==="Pilot Again"?"Next Pilot Ideas":form.decision==="Sunset Review"?"Before You Sunset":"Redesign Ideas"}</div>
                    <div className="text-xs text-slate-500 mt-0.5">Select any that apply — these save with the review. Full explanations in Guide & Resources → Redesign Ideas tab.</div>
                  </div>
                  <div className="divide-y divide-slate-50">
                    {suggestions.map(sg=>(
                      <label key={sg.id} className="flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50">
                        <input type="checkbox" className="mt-0.5 shrink-0" checked={selected.has(sg.id)}
                          onChange={e=>{
                            const next=new Set(selected);
                            e.target.checked?next.add(sg.id):next.delete(sg.id);
                            s("redesign_strategies",[...next].join(","));
                          }}/>
                        <div>
                          <div className="text-sm font-semibold text-slate-700">{sg.label}</div>
                          <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">{sg.detail}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              ):null;
            })()}
            {ta("Reason for Decision","decision_reason",2,"Why this decision was made, what context drove it…")}
            {ta("Action Items","action_items",3,"Specific next steps, who is responsible, and any deadlines. One item per line recommended.")}
            {inp("Next Review Date","next_review","date")}
          </>
        )}

        {/* Nav buttons */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-100">
          <button onClick={()=>setActiveStep(a=>Math.max(0,a-1))} disabled={activeStep===0}
            className="px-4 py-2 text-sm rounded-lg border border-slate-200 text-slate-700 disabled:opacity-30">← Back</button>
          <div className="flex items-center gap-2">
            {autoSaving&&<span className="text-xs text-slate-700 italic">Saving…</span>}
            {activeStep<STEPS.length-1?(
              <button onClick={async()=>{await autoSave();setActiveStep(a=>a+1);}}
                className="px-5 py-2 text-sm font-bold rounded-lg text-white" style={{background:"#00A9CE"}}>Next →</button>
            ):(
              <button onClick={save}
                className="px-6 py-2 text-sm font-bold rounded-lg text-white" style={{background:"#84BD00"}}>
                {editRow?"Update Review":"Save Review"}
              </button>
            )}
          </div>
        </div>
      </div>
      }
    </div>
  );
}






// ─── Reference Tab ────────────────────────────────────────────────────────────
// ─── Program Guide Section ────────────────────────────────────────────────────
const BUILTIN_GUIDE = [
  // ─ Open Access ──────────────────────────────────────────────────────────────
  {program:"Alcott Center and Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Apple Hill",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Bicentennial Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Bison Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Cambridge Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Candlewood Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Canterbury Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Cherbourg Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Children's Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Churchill Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Commons Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Cooper Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Crossings Pond",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Didier Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Drazner Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Emmerich Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Frenchman's Cove",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Ivy Hall Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Kilmer Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Lions Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Longfellow Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Marth Weiss Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Mill Creek Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Mirielle Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Nicole / Site 21",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Northwood / Detention",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Old Farm Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Oxford Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Prairie Grove Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Prairie School Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Raupp Museum",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Reiner Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Reservoir 7",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Risinger Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Rolling Hills",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Rolling Hills North",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Rylko Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Sommerset / Detention",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Tartan Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Veterans Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Weidner Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Wellington Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Westchester Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Willow Stream Park North",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Willow Stream Park South",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Windfield / Detention",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Windsor Ridge Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  {program:"Woodland Park",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"},
  // ─ Community Events ─────────────────────────────────────────────────────────
  {program:"Veterans Day",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Uniquely Us Events",type:"Large Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Earth Day Celebration",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Kite Fly",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Mighty Machine Meet-Up",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Flag Day",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"NNO",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Movies Under the Stars",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"BG Days",type:"Large Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Summer Kickoff",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Summer Concert Series",type:"Large Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Tots in the Park",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Canine Costume Contest",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Green Fair",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  {program:"Trick or Treat Trail",type:"Small Event",bucket:"Community Events",cr:"80-100% Subsidy"},
  // ─ Specialty Events ─────────────────────────────────────────────────────────
  {program:"Senior Expo",type:"Large Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Scout Badge Day",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Puzzle Palooza",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Productions / Recitals",type:"Production / Major Program",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Arts & Crafts Fair",type:"Large Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Holiday Shop",type:"Large Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Santa's Mailbox",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Superhero and Princess Party",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"BG STEM Expo",type:"Large Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"You've Been Egged",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Night Owl Egg Hunt",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Disc Golf Tournament",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Bow Wow Dog Expo",type:"Large Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Camping Under the Stars",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Glow & Show 5K",type:"Large Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Huck Finn Fishing Derby",type:"Large Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"AARP",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Cardboard Boat Regatta",type:"Large Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  {program:"Membership Appreciation",type:"Small Event",bucket:"Specialty Events",cr:"0-5% Subsidy"},
  // ─ Beg/Intro Activities ─────────────────────────────────────────────────────
  {program:"Kid Rock",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Gymnastics 2-6",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Karate Beginner",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Cricket Beginner",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Chess Beginner",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Karate Adult/Youth Beginning",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Tennis 4-6",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Twin Rinks",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Hot Shots",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Tae Kwon Do Beginner",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Safety Town",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Fencing Beginner",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Pickleball Clinic",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Junior Golf Level 1",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Adult Golf Level 1",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Lifeguard Classes",type:"Large Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Camp in a Bag",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"School Educational Programs",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Thanksgiving Class",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Love, Murder, Science",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Gardening Classes",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Mom and Me Tea",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Scout Programs",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Water Babies",type:"Large Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Water Tots",type:"Large Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Tadpoles",type:"Large Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Broadway Buddies",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Showbiz Kids",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Center Stage Stars",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Acting, Improv, Musical Theater",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Visual Arts Classes Beginners",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Dance Academy",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Nature Classroom Programs",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Family Dig Day",type:"Small Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  {program:"Affiliates",type:"Large Contractual Program",bucket:"Beg./Intro. Activities",cr:"100%+"},
  // ─ Drop-In Activities ───────────────────────────────────────────────────────
  {program:"Open Gym Sports",type:"Drop-In Program",bucket:"Drop In Activities",cr:"100-105%+"},
  {program:"Open Arts Studio",type:"Drop-In Program",bucket:"Drop In Activities",cr:"100-105%+"},
  {program:"Drop-In Fencing",type:"Drop-In Program",bucket:"Drop In Activities",cr:"100-105%+"},
  {program:"Drop-In Museum Visits",type:"Drop-In Program",bucket:"Drop In Activities",cr:"100-105%+"},
  // ─ Childcare Services ───────────────────────────────────────────────────────
  {program:"Camps (all)",type:"Camp",bucket:"Childcare Services",cr:"110-130%+"},
  {program:"Preschool",type:"Production / Major Program",bucket:"Childcare Services",cr:"110-130%+"},
  {program:"Clubhouse (all sites)",type:"Production / Major Program",bucket:"Childcare Services",cr:"110-130%+"},
  {program:"EC Classes",type:"Small Program",bucket:"Childcare Services",cr:"110-130%+"},
  // ─ Int/Adv Activities ───────────────────────────────────────────────────────
  {program:"Chess Intermediate / Advanced",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Computer Explorers",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Gymnastics 5-10",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Karate (Intermediate/Adv)",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Lacrosse",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Tennis 7-15",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Cheerleading",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Boys Flag Football",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Girls Flag Football",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"All-Star Sports",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"OTA",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Tae Kwon Do (Adv)",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Fencing (Intermediate/Adv)",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Adult Softball",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Adult Pickleball",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Adult Volleyball",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Adult Bags",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Adult Whiffleball",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Adult Kickball",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Aqua Arthritis",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Choose to Lose / Spring Fit",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Stress Management",type:"Small Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Team Fit & Strong",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Group Weight Lifting",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"TRX Core Training",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Youth Boxing",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Strong Girls",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Youth Fitness",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Teen Boxing",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Swim for Fitness",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Evolution Basketball Camp",type:"Camp",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Junior Golf Level 2",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Adult Golf Level 2",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Challenger Soccer Camp",type:"Camp",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Spring Fit Challenge",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Rotational Sports Conditioning",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Kickboxing Fitness",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Sound Journeys",type:"Small Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"FC Member Workshops",type:"Small Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Drawing & Painting",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Mah Jongg Tournament",type:"Small Event",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Adult Trips",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Cyclones Swim Team",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Hurricane Swim Team",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Group Swim Lessons",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Forever Fit",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Hatha Yoga",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Zumba",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Zumba Gold",type:"Large Contractual Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Wedding Dress Workshop",type:"Small Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Bingo Luncheon",type:"Small Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Monthly Parties",type:"Small Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Holiday Party",type:"Small Event",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Luncheons",type:"Small Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Youth Soccer",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"BG Singers",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"BG Singers Encore",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Scene Study",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Skyline Theater",type:"Production / Major Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Big Deal Acting Troupe",type:"Production / Major Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Visual Arts (Advanced)",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Dance Company",type:"Production / Major Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Winter Dance Prep",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"House League BBall",type:"League",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Adult Non-Musical",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Fall Children's Theater",type:"Production / Major Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Winter Teen Theater",type:"Production / Major Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Summer Musical",type:"Production / Major Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Fall Young Children's Musical",type:"Production / Major Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Spring Children's Theater",type:"Production / Major Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Swim Team Prep",type:"Large Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Audition Workshops",type:"Small Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  {program:"Swim Team Tryouts",type:"Small Program",bucket:"Intermediate/Adv. Activities",cr:"110-130%+"},
  // ─ Private/Semi-Private ─────────────────────────────────────────────────────
  {program:"FC Personal Training",type:"Large Program",bucket:"Private/Semi-Private Activities",cr:"130-150%+"},
  {program:"FC Reformer",type:"Large Program",bucket:"Private/Semi-Private Activities",cr:"130-150%+"},
  {program:"FC Pilates",type:"Large Program",bucket:"Private/Semi-Private Activities",cr:"130-150%+"},
  {program:"FC Wellness Coaching",type:"Large Program",bucket:"Private/Semi-Private Activities",cr:"130-150%+"},
  {program:"Golf Pro Lessons",type:"Large Contractual Program",bucket:"Private/Semi-Private Activities",cr:"130-150%+"},
  {program:"Private Swim Lessons",type:"Large Program",bucket:"Private/Semi-Private Activities",cr:"130-150%+"},
  {program:"Piano Lessons",type:"Large Contractual Program",bucket:"Private/Semi-Private Activities",cr:"130-150%+"},
  {program:"Swim Team Privates",type:"Large Program",bucket:"Private/Semi-Private Activities",cr:"130-150%+"},
  // ─ Specialized Services ─────────────────────────────────────────────────────
  {program:"FC Memberships",type:"Production / Major Program",bucket:"Specialized Activities",cr:"130-150%+"},
  {program:"5 Hour Pass",type:"Small Contractual Program",bucket:"Specialized Activities",cr:"130-150%+"},
  {program:"Season Pass",type:"Small Contractual Program",bucket:"Specialized Activities",cr:"130-150%+"},
  {program:"Golf Dome (admissions)",type:"Small Contractual Program",bucket:"Specialized Activities",cr:"130-150%+"},
  {program:"Dog Park",type:"Small Contractual Program",bucket:"Specialized Activities",cr:"130-150%+"},
  {program:"SNP Admission / Passes",type:"Small Contractual Program",bucket:"Specialized Activities",cr:"130-150%+"},
  {program:"WSP Admission / Passes",type:"Small Contractual Program",bucket:"Specialized Activities",cr:"130-150%+"},
  {program:"Senior Membership Fee",type:"Small Contractual Program",bucket:"Specialized Activities",cr:"130-150%+"},
  // ─ Rentals ──────────────────────────────────────────────────────────────────
  {program:"CAC Rentals",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"Alcott Rentals",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"GD Rentals",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"SNP Rentals",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"WSP Rentals",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"Amphitheater Rentals",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"Shelter Rentals",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"Fields & Courts Rentals",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"FC Rentals",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"Birthday Parties",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  {program:"Food Trucks",type:"Small Contractual Program",bucket:"Rentals",cr:"130-150%+"},
  // ─ Retail ───────────────────────────────────────────────────────────────────
  {program:"Concessions",type:"Small Contractual Program",bucket:"Retail & Consumables",cr:"130-150%+"},
  {program:"Pro Shop",type:"Small Contractual Program",bucket:"Retail & Consumables",cr:"130-150%+"},
];

const BUCKET_COLORS={"Open Access":"#F5E6EF","Community Events":"#FEF4DC","Specialty Events":"#fef9c3","Beg./Intro. Activities":"#EEF5E0","Drop In Activities":"#d1fae5","Childcare Services":"#E6F6FB","Intermediate/Adv. Activities":"#F5E6EF","Private/Semi-Private Activities":"#E6F6FB","Specialized Activities":"#FDF0E6","Rentals":"#f1f5f9","Retail & Consumables":"#f1f5f9"};
const BUCKET_TEXT={"Open Access":"#3730a3","Community Events":"#8A5E00","Specialty Events":"#854d0e","Beg./Intro. Activities":"#4A6B00","Drop In Activities":"#065f46","Childcare Services":"#007A99","Intermediate/Adv. Activities":"#990066","Private/Semi-Private Activities":"#990066","Specialized Activities":"#E35205","Rentals":"#334155","Retail & Consumables":"#334155"};
const BUCKET_CR={"Open Access":"100% Subsidy","Community Events":"80-100% Subsidy","Specialty Events":"0-5% Subsidy","Beg./Intro. Activities":"100%+ CR","Drop In Activities":"100-105%+ CR","Childcare Services":"110-130%+ CR","Intermediate/Adv. Activities":"110-130%+ CR","Private/Semi-Private Activities":"130-150%+ CR","Specialized Activities":"130-150%+ CR","Rentals":"130-150%+ CR","Retail & Consumables":"130-150%+ CR"};

function ProgramGuideSection({isManager,db}){
  const [search,setSearch]=useState("");
  const [custom,setCustom]=useState([]);
  const [loading,setLoading]=useState(true);
  const [showAdd,setShowAdd]=useState(false);
  const [editRow,setEditRow]=useState(null);
  const [form,setForm]=useState({program:"",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"});
  const [saving,setSaving]=useState(false);

  const BUCKETS=[...new Set(BUILTIN_GUIDE.map(g=>g.bucket))];
  const CR_OPTIONS=["100% Subsidy","80-100% Subsidy","0-5% Subsidy","100%+","100-105%+","110-130%+","130-150%+"];
  const [openBuckets,setOpenBuckets]=useState({});
  function toggleBucket(b){setOpenBuckets(prev=>({...prev,[b]:!prev[b]}));}

  async function loadCustom(){
    setLoading(true);
    const {data,error}=await db.from("admin_program_guide").select("*").order("bucket").order("program");
    if(error) console.warn("Program guide load error:", error.message);
    setCustom(data||[]);
    setLoading(false);
  }
  useEffect(()=>{loadCustom();},[]);

  async function saveEntry(){
    if(!form.program.trim()) return;
    setSaving(true);
    try {
      if(editRow){
        if(editRow.id){
          const {error:ue}=await db.from("admin_program_guide").update({program:form.program,type:form.type,bucket:form.bucket,cr:form.cr}).eq("id",editRow.id);
          if(ue) throw ue;
        } else {
          const {error:be}=await db.from("admin_program_guide").insert({...form,builtin_key:editRow.builtin_key||editRow.program});
          if(be) throw be;
        }
      } else {
        const {error:ne}=await db.from("admin_program_guide").insert({...form});
        if(ne) throw ne;
      }
      setShowAdd(false);
      setEditRow(null);
      setForm({program:"",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"});
      loadCustom();
    } catch(err){
      alert("Failed to save guide entry: "+(err.message||"unknown error"));
    }
    setSaving(false);
  }
  async function deleteEntry(id,builtinKey){
    if(id){
      const {error:de}=await db.from("admin_program_guide").delete().eq("id",id);
      if(de) setError("Guide delete error: "+de.message);
    } else if(builtinKey){
      const {error:ie}=await db.from("admin_program_guide").insert({program:builtinKey,type:"",bucket:"",cr:"",builtin_key:builtinKey,is_deleted:true});
      if(ie) setError("Guide tombstone error: "+ie.message);
    }
    loadCustom();
  }
  function startEdit(row){
    setEditRow(row);
    setForm({program:row.program,type:row.type,bucket:row.bucket,cr:row.cr});
    setShowAdd(true);
  }

  // Build merged entry list:
  // - Deleted built-ins are excluded
  // - Overridden built-ins show the override instead
  // - New custom entries appended
  const deletedKeys = new Set(custom.filter(c=>c.is_deleted&&c.builtin_key).map(c=>c.builtin_key));
  const overrideMap = {};
  custom.filter(c=>!c.is_deleted&&c.builtin_key).forEach(c=>{overrideMap[c.builtin_key]=c;});
  const mergedBuiltins = BUILTIN_GUIDE
    .filter(g=>!deletedKeys.has(g.program))
    .map(g=>overrideMap[g.program]?{...overrideMap[g.program],overridden:true}:{...g,builtin:true});
  const pureCustom = custom.filter(c=>!c.is_deleted&&!c.builtin_key).map(c=>({...c,custom:true}));
  const allEntries=[...mergedBuiltins,...pureCustom];
  const q=search.trim().toLowerCase();
  const filtered=q?allEntries.filter(g=>g.program.toLowerCase().includes(q)||g.type.toLowerCase().includes(q)||g.bucket.toLowerCase().includes(q)):null;

  const selCls="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white";

  return(
    <div className="p-5 space-y-5">
      <div>
        <h2 className="font-bold font-semibold text-base mb-1">Program Types & Guide</h2>
        <p className="text-sm text-slate-700">Every {DISTRICT_CONFIG.shortName} program mapped to its Program Type and 110% cost recovery target. Use this when entering a new program to pick the right type.</p>
      </div>

      {/* Program Type workload table */}
      <div className="rounded border border-slate-200 overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-800 text-slate-100 text-xs font-bold uppercase tracking-widest">Program Type Workload Reference</div>
        <table className="w-full text-xs">
          <thead><tr className="bg-slate-50 text-slate-700 uppercase tracking-wider text-left">
            <th className="px-4 py-2 font-semibold">Program Type</th>
            <th className="px-4 py-2 font-semibold">Default %</th>
            <th className="px-4 py-2 font-semibold">When to use</th>
          </tr></thead>
          <tbody>{PROGRAM_TYPES.map((t,i)=>(
            <tr key={t.label} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"}`}>
              <td className="px-4 py-2.5 font-semibold text-slate-800">{t.label}</td>
              <td className="px-4 py-2.5 font-mono text-slate-700">{(t.pct*100).toFixed(1)}%</td>
              <td className="px-4 py-2.5 text-slate-700 leading-snug">{t.hint}</td>
            </tr>
          ))}</tbody>
        </table>
        <div className="px-4 py-3  border-t border-amber-100 text-xs text-amber-800">
          <span className="font-bold">Camp & Clubhouse / Preschool supervisors:</span> Both types can stack quickly across multiple programs. Use <span className="font-semibold">Custom Workload %</span> to enter your actual total allocation for the full portfolio in one entry.
        </div>
      </div>

      {/* Search + add */}
      <div className="flex items-center gap-3 flex-wrap">
        <input value={search} onChange={e=>setSearch(e.target.value)}
          autoComplete="off" placeholder="Search program name, type, or bucket…"
          className="flex-1 min-w-48 rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:border-blue-400"/>
        {search&&<button onClick={()=>setSearch("")} className="text-xs text-slate-700 hover:text-slate-700">Clear</button>}
        <span className="text-xs text-slate-700">{filtered?`${filtered.length} match${filtered.length!==1?"es":""}`:`${allEntries.length} programs${custom.length>0?` (${custom.length} custom)`:""}`}</span>
        {isManager&&(
          <button onClick={()=>{setShowAdd(true);setEditRow(null);setForm({program:"",type:"Small Contractual Program",bucket:"Open Access",cr:"100% Subsidy"});}}
            className="text-xs font-bold px-3 py-2 rounded-lg text-white shrink-0" style={{background:"#00A9CE"}}>
            + Add Program
          </button>
        )}
      </div>

      {/* Manager add/edit form */}
      {isManager&&showAdd&&(
        <div className="rounded border border-slate-200 p-5 space-y-4 bg-slate-50">
          <div className="font-semibold text-slate-800 text-sm">{editRow?"Edit Entry":"Add Program to Guide"}</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Program Name *</label>
              <input value={form.program} onChange={e=>setForm(f=>({...f,program:e.target.value}))}
                className={selCls} placeholder="e.g. New Pilates Class"/>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Program Type</label>
              <select value={form.type} onChange={e=>setForm(f=>({...f,type:e.target.value}))} className={selCls}>
                {PROGRAM_TYPES.map(t=><option key={t.label}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Service Category</label>
              <select value={form.bucket} onChange={e=>{
                const b=e.target.value;
                const autoCR=BUCKET_CR[b]||"";
                setForm(f=>({...f,bucket:b,cr:autoCR}));
              }} className={selCls}>
                {BUCKETS.map(b=><option key={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">CR Target <span className="font-normal text-slate-700">(auto-fills from category)</span></label>
              <input value={form.cr} onChange={e=>setForm(f=>({...f,cr:e.target.value}))}
                className={selCls} placeholder="e.g. 110-130%+"/>
            </div>
          </div>
          <div className="flex gap-3">
            <button onClick={saveEntry} disabled={!form.program.trim()||saving}
              className="px-4 py-2 text-sm font-bold rounded-lg text-white disabled:opacity-40"
              style={{background:"#00A9CE"}}>{saving?"Saving…":editRow?"Update":"Save"}</button>
            <button onClick={()=>{setShowAdd(false);setEditRow(null);}}
              className="px-4 py-2 text-sm rounded-lg border border-slate-200 text-slate-700">Cancel</button>
          </div>
        </div>
      )}

      {/* Search results */}
      {filtered&&(
        <div className="rounded border border-slate-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
              <th className="px-4 py-2 text-left font-semibold">Program</th>
              <th className="px-4 py-2 text-left font-semibold">Program Type</th>
              <th className="px-4 py-2 text-left font-semibold">Service Category</th>
              <th className="px-4 py-2 text-left font-semibold">CR Target</th>
              {isManager&&<th className="px-4 py-2"/>}
            </tr></thead>
            <tbody>{filtered.map((g,i)=>(
              <tr key={i} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"}`}>
                <td className="px-4 py-2.5 font-medium text-slate-800">
                  {g.program}
                  {g.custom&&<span className="ml-1.5 text-xs font-semibold text-blue-500">custom</span>}{g.overridden&&<span className="ml-1.5 text-xs font-semibold text-amber-500">edited</span>}
                </td>
                <td className="px-4 py-2.5 text-slate-700 text-xs">{g.type}</td>
                <td className="px-4 py-2.5">
                  <span className="inline-block text-xs font-semibold px-2 py-0.5 rounded-full"
                    style={{background:BUCKET_COLORS[g.bucket]||"#f1f5f9",color:BUCKET_TEXT[g.bucket]||"#334155"}}>
                    {g.bucket}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-slate-700 text-xs font-mono">{g.cr}</td>
                {isManager&&<td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <button onClick={()=>startEdit(g)} className="text-xs text-slate-700 hover:text-slate-800 mr-2">Edit</button>
                  <button onClick={()=>deleteEntry(g.id,!g.id?g.program:null)} className="text-xs text-red-300 hover:text-red-600">Delete</button>
                </td>
                }
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {/* Grouped by bucket */}
      {!filtered&&BUCKETS.map(bucket=>{
        const builtIn=BUILTIN_GUIDE.filter(g=>g.bucket===bucket);
        const cust=custom.filter(g=>g.bucket===bucket);
        const items=[...builtIn,...cust.map(c=>({...c,custom:true}))];
        const bg=BUCKET_COLORS[bucket]||"#f1f5f9";
        const tx=BUCKET_TEXT[bucket]||"#334155";
        const isOpen=!!openBuckets[bucket];
        return(
          <div key={bucket} className="rounded border border-slate-200 overflow-hidden">
            <button onClick={()=>toggleBucket(bucket)}
              className="w-full px-4 py-2.5 flex items-center justify-between text-left transition hover:opacity-90"
              style={{background:bg}}>
              <span className="text-xs font-bold uppercase tracking-widest" style={{color:tx}}>{bucket}</span>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono font-semibold" style={{color:tx}}>{BUCKET_CR[bucket]}</span>
                <span className="text-xs" style={{color:tx,opacity:.7}}>{items.length} program{items.length!==1?"s":""}</span>
                <span className="text-xs font-bold" style={{color:tx,opacity:.6,transform:isOpen?"rotate(180deg)":"rotate(0deg)",display:"inline-block",transition:"transform .2s"}}>▼</span>
              </div>
            </button>
            {isOpen&&(
              <table className="w-full text-sm">
                <thead><tr className="bg-white text-xs text-slate-700 uppercase tracking-wider border-b border-slate-100">
                  <th className="px-4 py-2 text-left font-semibold">Program</th>
                  <th className="px-4 py-2 text-left font-semibold">Program Type to Use</th>
                  {isManager&&<th className="px-4 py-2"/>}
                </tr></thead>
                <tbody>{items.map((g,i)=>(
                  <tr key={i} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"}`}>
                    <td className="px-4 py-2.5 text-slate-800 font-medium">
                      {g.program}
                      {g.custom&&<span className="ml-1.5 text-xs font-semibold text-blue-500">custom</span>}{g.overridden&&<span className="ml-1.5 text-xs font-semibold text-amber-500">edited</span>}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 text-xs">{g.type}</td>
                    {isManager&&<td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button onClick={()=>startEdit(g)} className="text-xs text-slate-700 hover:text-slate-800 mr-2">Edit</button>
                      <button onClick={()=>deleteEntry(g.id,!g.id?g.program:null)} className="text-xs text-red-300 hover:text-red-600">Delete</button>
                    </td>
                    }
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );
}


// ─── CR target lookup by service category ─────────────────────────────────
// Single source of truth: SVC_TARGET_MAP (top of file).  The Fee Report, the
// per-program Pricing tab and the Summary tab all read the same bands.
function getCRTarget(p) {
  const t = SVC_TARGET_MAP[p.service_category||""];
  if (!t) return null;
  return {lo:t.min, hi:t.max, label:t.label, expectSubsidy:!!t.expectSubsidy};
}

// gap = positive means above target high (good), negative means below target lo (needs fee increase)
function crGap(crPct, target) {
  if (!target) return null;
  if (crPct >= target.lo) return crPct - target.hi; // if already in range or above, gap to top
  return crPct - target.lo; // negative = below floor
}

// Compute suggested next-FY fee using tiered logic:
//   Below target floor  → fee needed to reach the floor (priority fix)
//   Within target range → current fee + 3%, capped so CR doesn't exceed ceiling
//   Above target ceiling → hold (no increase; already over-recovering)
//   No target / no cost data → null (no suggestion)
// Resident fees land on the district's price points (multiples of feeStep, rounded up)
function toPricePoint(x){ const st=DISTRICT_CONFIG.feeStep||1; if(!(x>0)) return 0; return Math.ceil(x/st-1e-9)*st; }
// Out of district fee from a resident fee: × ratio, capped premium; rentals × rental ratio, no cap
function oodFeeFor(resFee, category){
  if(!(resFee>0)) return null;
  if(category==="Rentals") return Math.round(resFee*DISTRICT_CONFIG.rentalOodRatio);
  return Math.round(Math.min(resFee*DISTRICT_CONFIG.oodRatio, resFee+DISTRICT_CONFIG.oodMaxPremium));
}
// Enrollment needed to reach the target floor at a given fee, holding total cost where it is
function breakEvenEnrollment(fee, target, cr){ if(!(fee>0)||!target||!(cr.total>0)) return null; return Math.ceil(target.lo*cr.total/fee); }
const FEE_BASES=["per participant","per class","per session","per team","per day","per hour","per season","per month"];

// policy = {years, stepCap} from getFyConfig (feePhaseYears, feeStepCap).  Without it the
// below floor case jumps straight to the floor fee.  ctx = {fill, waitlist} lets the rule tell a
// price problem from a volume problem.  Suggested resident fees land on price points.
function calcSuggestedFee(crPct, target, cr, currentFee, policy=null, ctx={}) {
  if (!target || cr.total <= 0 || cr.enrollment <= 0) return {fee:null, reason:"no-target"};
  const enrollment = cr.enrollment;
  const totalCost  = cr.total;
  // Subsidized categories (Open Access, Community Events) are meant to run below
  // 100% — the board has chosen to fund them.  Never suggest a fee increase.
  if (target.expectSubsidy) return {fee:null, reason:"subsidy"};
  // The fee base is the entered fee when there is one, else revenue per participant.
  // A target fee is the base scaled by the gap in cost recovery: base × target ÷ CR.
  // That holds whether the fee is per class, per week or per season, because
  // revenue moves with price when every price point moves together.  When there is
  // no entered fee the base is revenue per participant, and base × target ÷ CR is
  // exactly target × total cost ÷ enrollment, the per participant formula.
  const base = currentFee > 0 ? currentFee : (cr.revenue / enrollment);
  const feeAt = pct => (crPct > 0 && base > 0) ? base * pct / crPct : (pct * totalCost) / enrollment;
  const fill = ctx && ctx.fill != null ? ctx.fill : null;
  const waitlist = ctx && ctx.waitlist > 0 ? ctx.waitlist : 0;
  const demand = fill != null && fill >= DISTRICT_CONFIG.highFillRate && waitlist > 0;
  const step = DISTRICT_CONFIG.feeStep||1;
  if (crPct < target.lo) {
    // Below floor: the fee that reaches the floor
    const needed = feeAt(target.lo);
    const stepCap = policy && policy.stepCap > 0 ? policy.stepCap : null;
    const common = {targetFee: toPricePoint(needed), demand, fill};
    // Volume problem: the room is mostly empty, so a big price move makes it worse.
    // Take the inflation step, keep the floor fee in view, and fix enrollment first.
    if (fill != null && fill < DISTRICT_CONFIG.lowFillRate && base > 0) {
      let small = toPricePoint(base * 1.03);
      if (!(small > base)) small = toPricePoint(base) + step;
      return {fee: Math.min(small, toPricePoint(needed)), reason:"volume", ...common, stepCap: stepCap||0};
    }
    if (!stepCap || !(base > 0)) return {fee: toPricePoint(needed), reason:"below-floor", ...common};
    const oneStep = base * (1 + stepCap);
    if (needed <= oneStep + 0.005) return {fee: toPricePoint(needed), reason:"below-floor", ...common};
    // Too big for one year: move the fee by the annual cap and report how long the path is.
    // Cost keeps growing about 3% a year while the fee climbs, so the gap closes at the
    // cap rate net of that growth.
    const years = Math.ceil(Math.log(needed / base) / Math.log((1 + stepCap) / 1.03));
    const phaseYears = policy.years > 0 ? policy.years : 5;
    const reachable = years <= phaseYears;
    return {fee: toPricePoint(oneStep), reason: reachable ? "phased" : "beyond-cap", ...common, yearsToTarget: years, phaseYears, stepCap};
  }
  if (crPct > target.hi && target.hi > 0) {
    // Above ceiling: hold
    return {fee: null, reason:"above-ceiling", demand, fill};
  }
  // Within range: 3% inflation increase on price points, never past the ceiling
  const increased = toPricePoint(base * 1.03);
  if (target.hi > 0) {
    const ceilingFee = feeAt(target.hi);
    if (increased > ceilingFee + 0.005) return {fee: null, reason:"in-range-hold", demand, fill, ceilingFee};
    if (!(increased > base)) return {fee: null, reason:"in-range-hold", demand, fill};
    return {fee: increased, reason:"in-range", demand, fill};
  }
  // Subsidy programs (hi===0): 3% on the fee if it has one, else no suggestion
  if (currentFee > 0 && increased > base) return {fee: increased, reason:"in-range", demand, fill};
  return {fee: null, reason:"no-target"};
}

// Data completeness checks for a Fee Report row.  Any ⚠ flag means the suggested
// fee is built on incomplete data and should be verified before acting on it.
function feeRowFlags(p, cr, revPerPart, currentFee) {
  const flags = [];
  const pa = withUmbrellaActuals(p);
  if (!p.service_category) flags.push({warn:true, text:"No service category — no target to compare against"});
  if (!pa.act_program_type && !(parseFloat(pa.act_custom_workload)>0)) flags.push({warn:true, text:"No Program Type on Actuals — FT staff cost is $0, so CR is overstated"});
  if (!(pa.act_facility_hours>0)) flags.push({warn:true, text:"No facility hours on Actuals — facility cost is $0"});
  if (!(currentFee>0)) flags.push({warn:false, text:"No current fee entered — using revenue per participant as the fee"});
  if (p.is_umbrella) flags.push({warn:false, text:"Umbrella program — fee shown is blended across sessions"});
  if (currentFee>0 && revPerPart!=null && Math.abs(revPerPart-currentFee)/currentFee > 0.15) flags.push({warn:true, text:"Revenue per participant differs from the entered fee by more than 15% — discounts, multiple price points, or a stale fee"});
  if (cr.enrollment>0 && cr.capacity>0 && cr.enrollment>cr.capacity) flags.push({warn:true, text:"Enrollment is higher than capacity — check Actuals"});
  return flags;
}

// Plain language explanation of one Fee Report row — the same numbers the row
// was computed from, shown step by step so staff can check the math themselves.
function FeeMathPanel({p, cr, target, currentFee, revPerPart, suggestedFee, sugReason, flags, sug=null}) {
  const pa  = withUmbrellaActuals(p);
  const cfg = getFyConfig(p.year);
  const customWL = parseFloat(pa.act_custom_workload)||0;
  const progType = pa.act_program_type||"";
  const wlPct = customWL>0 ? customWL/100 : (progType&&progType!=="Custom" ? (PROGRAM_TYPES.find(t=>t.label===progType)?.pct||0) : 0);
  const coPct = p.co_staff_name ? Math.min(wlPct, Math.max(0,(parseFloat(p.co_staff_workload_pct)||0)/100)) : 0;
  const priPct = wlPct - coPct;
  const priCost = cfg.useStaffCosts ? getStaffCost(p.staff_name, cfg.ftSalary) : cfg.ftSalary;
  const coCost  = cfg.useStaffCosts ? getStaffCost(p.co_staff_name, cfg.ftSalary) : cfg.ftSalary;
  const priOnFile = cfg.useStaffCosts && _staffCosts[staffKey(p.staff_name)]?.loaded_cost>0;
  const prop = cfg.compareEnabled ? calcCR(p,"act_","proposed") : null;
  const pcfg = cfg.compareEnabled ? getFyConfig(p.year,"proposed") : null;
  const ftCalc = wlPct>0
    ? `${p.staff_name||"staff"} ${priOnFile?"loaded cost":"default"} $${Math.round(priCost).toLocaleString()} × ${(priPct*100).toFixed(1)}%${coPct>0?` + ${p.co_staff_name} $${Math.round(coCost).toLocaleString()} × ${(coPct*100).toFixed(1)}%`:""} (${customWL>0?"custom":progType})`
    : "no Program Type selected → 0%";
  const d = {
    personnel:pa.act_personnel||0, commodities:pa.act_commodities||0, contractuals:pa.act_contractuals||0,
    other1:pa.act_other1||0, other2:pa.act_other2||0, clubhouse:pa.act_clubhouse_fee||0,
  };
  const rev = {r1:pa.act_revenue||0, r2:pa.act_revenue2||0, r3:pa.act_revenue3||0};
  const $ = n => "$"+Math.round(n||0).toLocaleString("en-US");
  const $$ = n => "$"+(n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
  const pc = n => ((n||0)*100).toFixed(1)+"%";
  const feeBase = currentFee>0 ? currentFee : revPerPart;
  const scaled   = currentFee>0 && cr.crPct>0;   // a fee is entered: scale it by the cost recovery gap (works for per class / per season fees)
  const floorFee = target && cr.enrollment>0 ? Math.ceil(scaled ? currentFee*target.lo/cr.crPct : (target.lo*cr.total)/cr.enrollment) : null;
  const ceilFee  = target && target.hi>0 && cr.enrollment>0 ? (scaled ? currentFee*target.hi/cr.crPct : (target.hi*cr.total)/cr.enrollment) : null;
  const feeFormula = pct => scaled
    ? <>{$$(currentFee)} × {pc(pct)} ÷ {pc(cr.crPct)}</>
    : <>{pc(pct)} × {$(cr.total)} ÷ {cr.enrollment}</>;

  const Line = ({label, calc, value, bold}) => (
    <div className="flex items-baseline gap-2 text-xs" style={{fontWeight:bold?700:400,color:bold?"#3d2b1a":"#5C462B"}}>
      <span className="shrink-0" style={{minWidth:"150px"}}>{label}</span>
      {calc&&<span className="flex-1 font-mono" style={{color:"#8A7A6A"}}>{calc}</span>}
      <span className="font-mono shrink-0" style={{minWidth:"80px",textAlign:"right"}}>{value}</span>
    </div>
  );

  let feeStory;
  if (sugReason==="subsidy") feeStory = <>This category ({target?.label}) is meant to be subsidized by tax dollars.  The app never suggests a fee increase for it.  If you want it to recover more, that is a board level policy change, not a pricing fix.</>;
  else if (sugReason==="no-target") feeStory = <>No service category target, or no cost or enrollment data, so there is nothing to compare the fee against.</>;
  else if (sugReason==="below-floor") feeStory = <>{pc(cr.crPct)} is below the {pc(target.lo)} floor.  The fee that reaches the floor is <span className="font-mono">{feeFormula(target.lo)} = <b>{$$(floorFee)}</b></span>{scaled?" (today's fee scaled by the gap in cost recovery, so it works for a per class, per week or per season fee)":" per participant"}{feeBase!=null&&<> ({(suggestedFee-feeBase)>=0?"+":""}{$$(suggestedFee-feeBase)} vs the {currentFee>0?"current fee":"current revenue per participant"} of {$$(feeBase)})</>}.  This assumes enrollment stays at {cr.enrollment} and all revenue comes from fees.  Rounded up to the next ${DISTRICT_CONFIG.feeStep} price point.</>;
  else if (sugReason==="phased"||sugReason==="beyond-cap") feeStory = <>{pc(cr.crPct)} is below the {pc(target.lo)} floor.  The fee that reaches the floor is <span className="font-mono">{feeFormula(target.lo)} = <b>{$$(floorFee)}</b></span>, which is {(floorFee/feeBase-1)>=0?"+":""}{((floorFee/feeBase-1)*100).toFixed(0)}% over the {currentFee>0?"current fee":"current revenue per participant"} of {$$(feeBase)}.  Increases are capped at {Math.round((sug?.stepCap||cfg.feeStepCap)*100)}% a year, so this year's step is <span className="font-mono">{$$(feeBase)} × {(1+(sug?.stepCap||cfg.feeStepCap)).toFixed(2)} = <b>{$$(suggestedFee)}</b></span>.  At that pace, with cost growing 3% a year, the floor is about {sug?.yearsToTarget} years away{sugReason==="beyond-cap"?<>, longer than the {sug?.phaseYears} year phase in period.  <b style={{color:"#B42318"}}>Sunset review:</b> pricing alone will not close this gap.  Run the four test review and decide whether to redesign, find a partner, cut cost, or divest.  Keep the capped step in the meantime.</>:<>, inside the {sug?.phaseYears} year phase in period, so keep stepping each year and watch enrollment.</>}  This assumes enrollment stays at {cr.enrollment}.</>;
  else if (sugReason==="volume") feeStory = <>{pc(cr.crPct)} is below the {pc(target.lo)} floor, but the program is only {Math.round((sug?.fill||0)*100)}% full.  Raising the price into an empty room makes it worse, so the suggestion is one small step to <b>{$$(suggestedFee)}</b> (about 3% on the price points) and the real work is enrollment.  The fee that would reach the floor at today's enrollment is {$$(floorFee)}; the better question is how many more participants it takes: see the floor needs figure once a fee is decided.</>;
  else if (sugReason==="in-range-hold") feeStory = <>{pc(cr.crPct)} is inside the {target.label} band.  A 3% increase rounded to the next ${DISTRICT_CONFIG.feeStep} price point would push cost recovery past the {pc(target.hi)} ceiling, so hold this year and take the step next year when costs have caught up.</>;
  else if (sugReason==="in-range") feeStory = <>{pc(cr.crPct)} is inside the {target.label} band, so the app applies a 3% inflation increase: <span className="font-mono">{$$(feeBase)} × 1.03 = {$$(feeBase*1.03)}</span>{ceilFee!=null&&<>, capped at the fee that would hit the {pc(target.hi)} ceiling (<span className="font-mono">{feeFormula(target.hi)} = {$$(ceilFee)}</span>)</>}.  Rounded up to the next ${DISTRICT_CONFIG.feeStep} price point: <b>{$$(suggestedFee)}</b>.</>;
  else if (sugReason==="above-ceiling") feeStory = <>{pc(cr.crPct)} is above the {pc(target.hi)} ceiling.  The program is already over recovering, so the app says hold.  Consider whether the extra margin is intentional or whether the fee could come down to grow enrollment.</>;
  else feeStory = <>No actuals yet.  Enter actual revenue, enrollment and costs on the program's Actuals tab.</>;

  return (
    <div className="px-4 py-3 space-y-3" style={{background:"#FBFAF7",borderLeft:"3px solid #00A9CE"}}>
      {flags.length>0&&(
        <div className="space-y-0.5">
          {flags.map((f,i)=>(
            <div key={i} className="text-xs font-semibold" style={{color:f.warn?"#8A5E00":"#6B5744"}}>{f.warn?"⚠":"ℹ"} {f.text}</div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-0.5">
          <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"#5C462B"}}>Total program cost</div>
          <Line label="Direct costs" calc={`personnel ${$(d.personnel)} + commodities ${$(d.commodities)} + contractuals ${$(d.contractuals)}${d.other1?` + other ${$(d.other1)}`:""}${d.other2?` + other 2 ${$(d.other2)}`:""}${d.clubhouse?` + clubhouse ${$(d.clubhouse)}`:""}`} value={$(cr.direct)}/>
          <Line label={`+ Admin overhead (${pc(cfg.adminOverhead).replace(".0","")})`} calc={`${$(cr.direct)} × ${cfg.adminOverhead}`} value={$(cr.ao)}/>
          <Line label="+ FT staff allocation" calc={ftCalc} value={$(cr.ftStaff)}/>
          <Line label="+ Facility charge" calc={`${pa.act_facility_hours||0} hrs × $${cfg.facilityRate}/hr`} value={$(cr.facility)}/>
          {cfg.capitalRate>0&&<Line label={cr.capitalInTotal?"+ Infrastructure reinvestment":"Infrastructure reinvestment (shown, not in total)"} calc={`${pa.act_facility_hours||0} hrs × $${cfg.capitalRate}/hr`} value={$(cr.capital)}/>}
          <Line label={cfg.capitalRate>0&&!cr.capitalInTotal?"= Total operating cost":"= Total cost"} value={$(cr.total)} bold/>
          {cfg.capitalRate>0&&!cr.capitalInTotal&&<Line label="With capital" calc={`CR with capital ${pc(cr.crPctWithCapital)}`} value={$(cr.totalWithCapital)}/>}
        </div>
        <div className="space-y-0.5">
          <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"#5C462B"}}>Revenue and cost recovery</div>
          <Line label="Revenue" calc={`${$(rev.r1)}${rev.r2?` + ${pa.revenue2_label||"revenue 2"} ${$(rev.r2)}`:""}${rev.r3?` + ${pa.revenue3_label||"revenue 3"} ${$(rev.r3)}`:""}`} value={$(cr.revenue)}/>
          <Line label="Enrollment" calc={cr.capacity>0?`of ${cr.capacity} capacity (${pc(cr.fillRate)} full)`:""} value={String(cr.enrollment||0)}/>
          <Line label="Revenue per participant" calc={cr.enrollment>0?`${$(cr.revenue)} ÷ ${cr.enrollment}`:""} value={revPerPart!=null?$$(revPerPart):"—"}/>
          <Line label="Current fee (entered)" calc={currentFee>0?"":"none — using revenue per participant"} value={currentFee>0?$$(currentFee):"—"}/>
          <Line label="Cost recovery" calc={cr.total>0?`${$(cr.revenue)} ÷ ${$(cr.total)}`:""} value={pc(cr.crPct)} bold/>
          <Line label="Target band" calc={p.service_category||"no category"} value={target?target.label:"—"}/>
        </div>
      </div>
      <div className="rounded px-3 py-2 text-xs" style={{background:"#fff",border:"1px solid rgba(92,70,43,0.12)",color:"#3d2b1a"}}>
        <span className="font-bold" style={{color:"#007A99"}}>Suggested fee: </span>{feeStory}
      </div>
      {prop&&(
        <div className="rounded px-3 py-2 text-xs" style={{background:"#FBF4E6",border:"1px solid rgba(138,94,0,0.2)",color:"#3d2b1a"}}>
          <div className="font-bold mb-1" style={{color:"#8A5E00"}}>Proposed method (preview, not in use)</div>
          <div className="flex flex-wrap gap-x-4 gap-y-0.5">
            <span>Overhead {pc(pcfg.adminOverhead).replace(".0","")}: <b>{$(prop.ao)}</b></span>
            <span>FT staff{pcfg.useStaffCosts?" at loaded cost":""}: <b>{$(prop.ftStaff)}</b></span>
            <span>Facility ${pcfg.facilityRate}/hr: <b>{$(prop.facility)}</b></span>
            {pcfg.capitalRate>0&&<span>Infrastructure ${pcfg.capitalRate}/hr: <b>{$(prop.capital)}</b></span>}
            <span>Total: <b>{$(prop.total)}</b></span>
            <span>CR: <b>{pc(prop.crPct)}</b> vs {pc(cr.crPct)} today</span>
          </div>
        </div>
      )}
    </div>
  );
}

// Small inline input that keeps its own text while you type and saves on blur
// or Enter.  Module level so the row never remounts it mid keystroke.
function FeeInline({value,onSave,placeholder="",width=64,money=true,text=false,title,disabled=false,danger=false}){
  const [v,setV]=useState(value==null?"":String(value));
  const [focus,setFocus]=useState(false);
  useEffect(()=>{ if(!focus) setV(value==null?"":String(value)); },[value,focus]);
  const commit=()=>{ setFocus(false); const t=v.trim(); if(text){ if(t!==(value||"")) onSave(t); return; } const n=t===""?null:parseFloat(t); if(t!==""&&isNaN(n)) { setV(value==null?"":String(value)); return; } if(n!==(value==null?null:parseFloat(value))) onSave(n); };
  return (
    <span style={{display:width==="100%"?"flex":"inline-flex",width:width==="100%"?"100%":undefined,alignItems:"center",gap:2}} title={title}>
      {money&&!text&&<span style={{color:"#A09080",fontSize:"12px"}}>$</span>}
      <input type={text?"text":"number"} min={text?undefined:0} step={text?undefined:"0.01"} value={v} placeholder={placeholder} readOnly={disabled}
        onFocus={()=>setFocus(true)} onChange={e=>setV(e.target.value)} onBlur={commit}
        onKeyDown={e=>{ if(e.key==="Enter") e.target.blur(); if(e.key==="Escape"){ setV(value==null?"":String(value)); e.target.blur(); } }}
        style={{width,fontSize:"13px",fontFamily:text?"inherit":"monospace",border:"1px solid "+(danger?"#E35205":"rgba(92,70,43,0.28)"),borderRadius:"4px",padding:"5px 6px",outline:"none",background:disabled?"#F3EFE8":"#fff",color:disabled?"#8A7A6A":undefined,cursor:disabled?"not-allowed":undefined,boxSizing:"border-box"}}/>
    </span>
  );
}

function nextFY(fy){ const m=/^(\d{2})-(\d{2})$/.exec(fy||""); if(!m) return ""; const a=parseInt(m[1])+1, b=parseInt(m[2])+1; return `${String(a).padStart(2,"0")}-${String(b).padStart(2,"0")}`; }
function priorFY(fy){ const m=/^(\d{2})-(\d{2})$/.exec(fy||""); if(!m) return ""; const a=parseInt(m[1])-1, b=parseInt(m[2])-1; return `${String(a).padStart(2,"0")}-${String(b).padStart(2,"0")}`; }
// "$25/$31" the way the district's Master Fee Report writes resident / out of district
function feePair(r,nr){ const f=n=>n==null||n===""||isNaN(parseFloat(n))?null:"$"+(Math.round(parseFloat(n)*100)/100).toLocaleString("en-US",{minimumFractionDigits:0,maximumFractionDigits:2}); const a=f(r), b=f(nr); if(!a&&!b) return ""; if(a&&b) return `${a}/${b}`; return a||b; }

function FeeReportTab({programs, onOpenProgram, isManager=false, staffName=""}) {
  const me = (staffName||"").trim();
  const canApprove = DISTRICT_CONFIG.feeApprovers.includes(me.toLowerCase());
  const [view,       setView]       = useState("report");   // report | summary
  const [adopt,      setAdopt]      = useState(null);       // {at, by} for the FY being decided, from fy_config
  const [confirmAdopt,setConfirmAdopt]=useState(false);
  const [explainId,  setExplainId]  = useState(null);
  const [filterArea, setFilterArea] = useState("All");
  const [filterCat,  setFilterCat]  = useState("All");
  const [filterFlag, setFilterFlag] = useState("All");   // All | needs-attention | clean | undecided | decided | raise
  const [groupBy,    setGroupBy]    = useState("area");  // area | category | none
  const [sortCol,    setSortCol]    = useState("name");
  const [sortDir,    setSortDir]    = useState("asc");
  const [ov,         setOv]         = useState({});      // {id: {fee, fee_ood, fee_next, fee_next_nonres, fee_contractual, fee_note}} saved overrides
  const [saving,     setSaving]     = useState(null);
  const [expanded,   setExpanded]   = useState(null);
  const [fySel,      setFySel]      = useState("");
  const [msg,        setMsg]        = useState("");
  const [confirmFill,setConfirmFill]= useState(false);
  const flash=t=>{ setMsg(t); setTimeout(()=>setMsg(""),3500); };

  async function savePatch(id, patch, raw=false) {
    if(!raw){
      if(adopt&&adopt.at){ flash(`Locked: FY ${nxt} fees were adopted by the board on ${new Date(adopt.at).toLocaleDateString()}.  An approver can unlock them above.`); return false; }
      const decisionKeys=["fee_next","fee_next_nonres","fee_contractual"];
      if(decisionKeys.some(k=>k in patch)){
        patch={...patch, fee_proposed_by: me||null, fee_proposed_at: new Date().toISOString(), fee_approved_by:null, fee_approved_at:null};
      } else if("fee_note" in patch){
        patch={...patch, fee_proposed_by: (ov[id]&&ov[id].fee_proposed_by)||programs.find(p=>p.id===id)?.fee_proposed_by||me||null};
      }
    }
    setSaving(id);
    const {error} = await supabase.from("programs").update(patch).eq("id", id);
    setSaving(null);
    if (error) { flash("Save failed: "+error.message); return false; }
    setOv(prev=>({...prev,[id]:{...(prev[id]||{}),...patch}}));
    return true;
  }

  const fyOptions = useMemo(()=>{
    const fys = [...new Set(programs.filter(p=>!p.is_archived&&!p.is_deleted).map(p=>toFY(p.year)).filter(Boolean))];
    return fys.sort().reverse();
  },[programs]);
  const detectedFY = useMemo(()=>{
    const fys = programs.filter(p=>!p.is_archived&&!p.is_deleted)
      .filter(p=>{const c=calcCR(p,"act_");return c.revenue>0&&c.enrollment>0;})
      .map(p=>toFY(p.year)).filter(Boolean);
    if (!fys.length) return fyOptions[0]||null;
    return fys.sort().reverse()[0];
  },[programs,fyOptions]);
  const currentFY = fySel||detectedFY;
  const nxt = nextFY(currentFY);
  useEffect(()=>{ const c=_fyConfig[currentFY]||{}; setAdopt(c.fee_adopted_at?{at:c.fee_adopted_at,by:c.fee_adopted_by||""}:null); setConfirmAdopt(false); },[currentFY]);
  const locked = !!(adopt&&adopt.at);
  async function setAdopted(on){
    const payload={fiscal_year:currentFY, fee_adopted_at:on?new Date().toISOString():null, fee_adopted_by:on?me:null};
    const {error}=await supabase.from("fy_config").upsert(payload,{onConflict:"fiscal_year"});
    if(error){ flash("Could not save: "+error.message); return; }
    _fyConfig[currentFY]={...(_fyConfig[currentFY]||{}),...payload};
    setAdopt(on?{at:payload.fee_adopted_at,by:me}:null); setConfirmAdopt(false);
    flash(on?`FY ${nxt} fees marked adopted and locked`:`FY ${nxt} fees unlocked`);
  }
  async function approveRow(r, on){
    const patch=on?{fee_approved_by:me,fee_approved_at:new Date().toISOString()}:{fee_approved_by:null,fee_approved_at:null};
    await savePatch(r.p.id, patch, true);
  }
  // Fee and cost recovery history by program name, for the row's history line
  const history = useMemo(()=>{
    const map={};
    programs.filter(p=>!p.is_archived&&!p.is_deleted&&p.year&&toFY(p.year)<currentFY).forEach(p=>{
      const k=(p.name||"").trim().toLowerCase(); if(!k) return;
      const cr=calcCR(p,"act_");
      (map[k]=map[k]||[]).push({fy:toFY(p.year),fee:parseFloat(p.fee)||0,cr:cr.enrollment>0&&cr.total>0?cr.crPct:null});
    });
    Object.values(map).forEach(a=>a.sort((x,y)=>y.fy.localeCompare(x.fy)));
    return map;
  },[programs,currentFY]);

  const activeProgs = useMemo(()=>programs.filter(p=>!p.is_archived&&!p.is_deleted&&toFY(p.year)===currentFY),[programs,currentFY]);
  const areas = useMemo(()=>[...new Set(activeProgs.map(p=>p.area).filter(Boolean))].sort(),[activeProgs]);
  const cats  = useMemo(()=>[...new Set(activeProgs.map(p=>p.service_category).filter(Boolean))].sort(),[activeProgs]);

  const built = useMemo(()=>activeProgs.map(p0=>{
    const p = {...p0, ...(ov[p0.id]||{})};
    const cr         = calcCR(p,"act_");
    const hasActuals = cr.enrollment>0 && cr.total>0;
    const revPerPart = cr.enrollment>0 ? cr.revenue/cr.enrollment : null;
    const crPct      = cr.crPct;
    const target     = getCRTarget(p);
    const currentFee = parseFloat(p.fee)||0;
    const currentOOD = parseFloat(p.fee_ood)||0;
    const fyc        = getFyConfig(p.year);
    const pa         = withUmbrellaActuals(p);
    const capacity   = parseInt(pa.act_capacity)||0;
    const fillRate   = capacity>0&&cr.enrollment>0 ? cr.enrollment/capacity : null;
    const waitlist   = parseInt(pa.waitlist)||0;
    const sug        = hasActuals ? calcSuggestedFee(crPct, target, cr, currentFee, {years:fyc.feePhaseYears, stepCap:fyc.feeStepCap}, {fill:fillRate, waitlist}) : {fee:null, reason:"no-data"};
    const suggestedFee=sug.fee, sugReason=sug.reason;
    const suggestedOOD= suggestedFee!=null ? oodFeeFor(suggestedFee, p.area) : null;
    const marketFee  = parseFloat(p.market_fee)||0;
    const aboveMarket= marketFee>0&&suggestedFee!=null&&suggestedFee>marketFee*1.10;
    const feeBasis   = p.fee_basis||"per participant";
    const feeBase    = currentFee>0 ? currentFee : revPerPart;
    const dollarChange = (suggestedFee!=null && feeBase!=null && feeBase>0) ? suggestedFee - feeBase : null;
    const flags      = hasActuals ? feeRowFlags(p, cr, revPerPart, currentFee) : [];
    const warnCount  = flags.filter(f=>f.warn).length;
    const propCR     = hasActuals && getFyConfig(p.year).compareEnabled ? calcCR(p,"act_","proposed").crPct : null;
    const feeNext    = p.fee_next==null||p.fee_next===""?null:parseFloat(p.fee_next);
    const feeNextOOD = p.fee_next_nonres==null||p.fee_next_nonres===""?null:parseFloat(p.fee_next_nonres);
    const decided    = feeNext!=null;
    // Revenue effect of the decision: this year's revenue scaled by the fee change
    // (next ÷ current).  Works for per class, per week or per season fees; with no
    // entered fee the base is revenue per participant and it equals next × enrollment.
    const newRevenue = decided && feeBase!=null && feeBase>0 ? (cr.revenue>0 ? cr.revenue*(feeNext/feeBase) : feeNext*cr.enrollment) : null;
    const impact     = newRevenue!=null ? newRevenue-cr.revenue : null;
    const nextCR     = newRevenue!=null && hasActuals && cr.total>0 ? newRevenue/(cr.total*1.03) : null;
    const breakEven  = decided && hasActuals ? breakEvenEnrollment(feeNext, target, cr) : null;
    const proposedBy = p.fee_proposed_by||"", proposedAt=p.fee_proposed_at||null;
    const approvedBy = p.fee_approved_by||"", approvedAt=p.fee_approved_at||null;
    const approved   = decided && !!approvedBy;
    // A decided fee far from the suggestion (or from this year's fee when the suggestion is hold) needs a reason
    const refFee     = suggestedFee!=null ? suggestedFee : (currentFee>0 ? currentFee : revPerPart);
    const departure  = decided && refFee>0 ? Math.abs(feeNext-refFee)/refFee : 0;
    const needsReason= decided && departure>DISTRICT_CONFIG.feeReasonThreshold && !(p.fee_note||"").trim();
    const hist       = history[(p.name||"").trim().toLowerCase()]||[];
    const lastChanged= (()=>{ if(!(currentFee>0)) return null; let fy=currentFY; for(const h of hist){ if(h.fee>0&&Math.abs(h.fee-currentFee)<0.005) fy=h.fy; else break; } return fy; })();  // next year cost +3%
    return {p, cr, hasActuals, revPerPart, crPct, target, currentFee, currentOOD, feeBase, suggestedFee, suggestedOOD, sugReason, sug, dollarChange, flags, warnCount, propCR, feeNext, feeNextOOD, decided, impact, nextCR, breakEven, capacity, fillRate, waitlist, marketFee, aboveMarket, feeBasis, proposedBy, proposedAt, approvedBy, approvedAt, approved, departure, needsReason, hist, lastChanged, contractual:!!p.fee_contractual, note:p.fee_note||""};
  }),[activeProgs, ov]);

  const rows = useMemo(()=>{
    let list = built;
    if (filterArea !== "All") list = list.filter(r=>r.p.area===filterArea);
    if (filterCat  !== "All") list = list.filter(r=>r.p.service_category===filterCat);
    if (filterFlag==="needs-attention") list = list.filter(r=>r.warnCount>0);
    else if (filterFlag==="clean")      list = list.filter(r=>r.hasActuals&&r.warnCount===0);
    else if (filterFlag==="undecided")  list = list.filter(r=>!r.decided);
    else if (filterFlag==="decided")    list = list.filter(r=>r.decided);
    else if (filterFlag==="raise")      list = list.filter(r=>["below-floor","phased","beyond-cap","volume"].includes(r.sugReason));
    else if (filterFlag==="volume")     list = list.filter(r=>r.sugReason==="volume");
    else if (filterFlag==="needs-reason") list = list.filter(r=>r.needsReason);
    else if (filterFlag==="approved")   list = list.filter(r=>r.approved);
    else if (filterFlag==="unapproved") list = list.filter(r=>r.decided&&!r.approved);
    else if (filterFlag==="sunset")     list = list.filter(r=>r.sugReason==="beyond-cap");
    const sorted=[...list].sort((a,b)=>{
      let va=0,vb=0;
      if      (sortCol==="name")        {va=a.p.name||"";     vb=b.p.name||"";}
      else if (sortCol==="currentFee")  {va=a.currentFee;     vb=b.currentFee;}
      else if (sortCol==="revPerPart")  {va=a.revPerPart??-1; vb=b.revPerPart??-1;}
      else if (sortCol==="cr")          {va=a.crPct;          vb=b.crPct;}
      else if (sortCol==="suggested")   {va=a.suggestedFee??-1;vb=b.suggestedFee??-1;}
      else if (sortCol==="next")        {va=a.feeNext??-1;    vb=b.feeNext??-1;}
      else if (sortCol==="impact")      {va=a.impact??-9e9;   vb=b.impact??-9e9;}
      if (typeof va==="string") return sortDir==="asc"?va.localeCompare(vb):vb.localeCompare(va);
      return sortDir==="asc"?va-vb:vb-va;
    });
    if (groupBy==="none") return sorted;
    const key=r=>groupBy==="area"?(r.p.area||"No area"):(r.p.service_category||"No category");
    return [...sorted].sort((a,b)=>key(a).localeCompare(key(b)));
  },[built,filterArea,filterCat,filterFlag,sortCol,sortDir,groupBy]);
  const groupKey=r=>groupBy==="area"?(r.p.area||"No area"):groupBy==="category"?(r.p.service_category||"No category"):"";

  function toggleSort(col){ if(sortCol===col) setSortDir(d=>d==="asc"?"desc":"asc"); else {setSortCol(col); setSortDir("asc");} }

  const compareOn     = rows.some(r=>r.propCR!=null);
  const belowFloor    = rows.filter(r=>["below-floor","phased","beyond-cap","volume"].includes(r.sugReason)).length;
  const volumeN       = rows.filter(r=>r.sugReason==="volume").length;
  const approvedN     = rows.filter(r=>r.approved).length;
  const needReasonN   = rows.filter(r=>r.needsReason).length;
  const sunsetN       = rows.filter(r=>r.sugReason==="beyond-cap").length;
  const policyFY      = getFyConfig(currentFY);
  const noData        = rows.filter(r=>r.sugReason==="no-data").length;
  const needsCheck    = rows.filter(r=>r.warnCount>0).length;
  const decidedN      = rows.filter(r=>r.decided).length;
  const impactTotal   = rows.reduce((s,r)=>s+(r.impact||0),0);
  const totalRevenue  = rows.reduce((s,r)=>s+r.cr.revenue,0);

  const fmt$   = n => "$"+(n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
  const fmt$0  = n => (n<0?"-":"")+"$"+Math.abs(Math.round(n||0)).toLocaleString("en-US");
  const fmtPct = n => ((n||0)*100).toFixed(1)+"%";
  const reasonText = r =>
    r==="below-floor"   ? "Raise to target floor" :
    r==="phased"        ? "Step toward target floor (annual cap)" :
    r==="volume"        ? "Volume problem: inflation step only, fix enrollment" :
    r==="in-range-hold" ? "Hold (3% step would pass the ceiling)" :
    r==="beyond-cap"    ? "Annual cap step; target out of reach, sunset review" :
    r==="in-range"      ? "3% inflation increase" :
    r==="above-ceiling" ? "Hold (above ceiling)" :
    r==="subsidy"       ? "Subsidized category — no increase" :
    r==="no-data"       ? "No actuals" : "No target set";

  // Fill next year's fee from the suggestion: whole dollars, and keep the same out of district premium
  function useSuggested(r){
    if(r.suggestedFee==null) return;
    const next=Math.round(r.suggestedFee);
    const patch={fee_next:next, fee_next_nonres:oodFeeFor(next, r.p.area)};
    if(!r.note) patch.fee_note=r.sugReason==="volume"?`Fill ${Math.round((r.fillRate||0)*100)}%: inflation step only, enrollment first (floor fee $${r.sug.targetFee}, CR ${fmtPct(r.crPct)})`:r.sugReason==="phased"?`Year 1 of ${r.sug.yearsToTarget} toward $${r.sug.targetFee} (CR ${fmtPct(r.crPct)} vs ${r.target?.label||""})`:r.sugReason==="beyond-cap"?`Capped increase; target $${r.sug.targetFee} not reachable in ${r.sug.phaseYears} years, sunset review (CR ${fmtPct(r.crPct)})`:reasonText(r.sugReason)+(r.sugReason==="below-floor"?` (CR ${fmtPct(r.crPct)} vs ${r.target?.label||""})`:"");
    savePatch(r.p.id,patch);
  }
  async function fillAllUndecided(){
    const todo=rows.filter(r=>!r.decided&&r.suggestedFee!=null&&r.warnCount===0);
    if(!confirmFill){ setConfirmFill(true); flash(`Click again to fill ${todo.length} undecided program(s) with the suggested fee (rows with data flags are skipped)`); setTimeout(()=>setConfirmFill(false),6000); return; }
    setConfirmFill(false);
    for(const r of todo){ await useSuggested(r); }
    flash(`Filled ${todo.length} program(s)`);
  }
  async function holdCurrent(r){
    const patch={fee_next:r.currentFee>0?r.currentFee:(r.revPerPart!=null?Math.round(r.revPerPart):null)};
    patch.fee_next_nonres=r.currentOOD>0?r.currentOOD:oodFeeFor(patch.fee_next,r.p.area);
    if(!r.note) patch.fee_note="Hold";
    if(patch.fee_next!=null) savePatch(r.p.id,patch);
  }

  // Two or three plain sentences about a program's fee, for a brochure note or a resident's question
  function explainRow(r){
    const name=r.p.name||"This program"; const cat=(r.p.service_category||r.p.area||"program").replace(/\/Adv\./i,"/Advanced").replace(/\bIntro\b/i,"Introductory");
    const an=/^[aeiou]/i.test(cat)?"an":"a";
    const fee=r.currentFee>0?fmt$(r.currentFee):(r.revPerPart!=null?fmt$(r.revPerPart)+" per participant on average":null);
    const parts=[];
    if(r.target&&r.target.expectSubsidy){
      parts.push(`${name} is ${an} ${cat.toLowerCase()} program.  The district intentionally subsidizes it because it serves the whole community, so fees cover only part of the cost and tax dollars${r.p.area==="Special Events"?" and sponsors":""} cover the rest.`);
    } else {
      parts.push(`${name} is ${an} ${cat.toLowerCase()} program.  Its fee${fee?` of ${fee}`:""} is set to cover ${r.target?`${Math.round(r.target.lo*100)}% to ${Math.round(r.target.hi*100)}%`:"its share"} of the full cost of running it: instructors and supplies, a share of district administration, staff time and the building.`);
      if(r.hasActuals) parts.push(`This year it covered ${fmtPct(r.crPct)}${r.target?(r.crPct<r.target.lo?", below that range":r.crPct>r.target.hi?", above that range":", inside that range"):""}.`);
    }
    if(r.decided&&r.feeNext!=null){
      const base=r.currentFee>0?r.currentFee:r.revPerPart;
      const chg=base>0?(r.feeNext/base-1):null;
      if(chg!=null&&Math.abs(chg)<0.005) parts.push(`For next year the fee holds at ${fmt$(r.feeNext)}.`);
      else if(chg!=null) parts.push(`For next year the fee moves to ${fmt$(r.feeNext)} (${chg>0?"+":""}${Math.round(chg*100)}%)${r.sugReason==="phased"||r.sugReason==="beyond-cap"?", the first step of a gradual change the district caps at "+Math.round((r.sug.stepCap||0.15)*100)+"% a year":r.sugReason==="in-range"?", in line with cost increases":""}.`);
      else parts.push(`For next year the fee is ${fmt$(r.feeNext)}.`);
      if(r.note) parts.push(r.note.endsWith(".")?r.note:r.note+".");
    }
    parts.push(`Resident fees are set first; out of district fees are ${DISTRICT_CONFIG.oodRatio*100-100}% higher${r.p.area==="Rentals"?"":` up to $${DISTRICT_CONFIG.oodMaxPremium} more`}.`);
    return parts.join("  ");
  }
  // One page for the board: totals, the largest changes, the method
  function summaryData(){
    const all=built; const dec=all.filter(r=>r.decided);
    const chg=r=>{ const base=r.currentFee>0?r.currentFee:r.revPerPart; return base>0&&r.feeNext!=null?r.feeNext/base-1:null; };
    const inc=dec.filter(r=>(chg(r)||0)>0.005).length, dcr=dec.filter(r=>(chg(r)||0)<-0.005).length, hold=dec.length-inc-dcr;
    const sunset=all.filter(r=>r.sugReason==="beyond-cap").length, vol=all.filter(r=>r.sugReason==="volume").length;
    const impact=dec.reduce((a,r)=>a+(r.impact||0),0);
    const largest=[...dec].sort((a,b)=>Math.abs(b.impact||0)-Math.abs(a.impact||0)).slice(0,10);
    const byArea={}; all.forEach(r=>{ const k=r.p.area||"No area"; const o=byArea[k]=byArea[k]||{area:k,n:0,decided:0,approved:0,impact:0}; o.n++; if(r.decided){o.decided++; o.impact+=r.impact||0;} if(r.approved) o.approved++; });
    return {all,dec,inc,dcr,hold,sunset,vol,impact,largest,chg,byArea:Object.values(byArea).sort((a,b)=>a.area.localeCompare(b.area)),approved:all.filter(r=>r.approved).length};
  }
  function printSummary(){
    const d=summaryData(); const cfg=getFyConfig(currentFY);
    const esc=t=>String(t??"").replace(/&/g,"&amp;").replace(/</g,"&lt;");
    const rowsHtml=d.largest.map(r=>`<tr><td>${esc(r.p.name)}</td><td>${esc(r.p.area)}</td><td class=n>${r.currentFee>0?fmt$(r.currentFee):(r.revPerPart!=null?fmt$(r.revPerPart)+"*":"")}</td><td class=n>${fmt$(r.feeNext)}</td><td class=n>${d.chg(r)!=null?(d.chg(r)>0?"+":"")+Math.round(d.chg(r)*100)+"%":""}</td><td class=n>${(r.impact>=0?"+":"")+fmt$0(r.impact||0)}</td><td>${esc(r.note||reasonText(r.sugReason))}</td></tr>`).join("");
    const areaHtml=d.byArea.map(a=>`<tr><td>${esc(a.area)}</td><td class=n>${a.n}</td><td class=n>${a.decided}</td><td class=n>${a.approved}</td><td class=n>${(a.impact>=0?"+":"")+fmt$0(a.impact)}</td></tr>`).join("");
    const html=`<!doctype html><html><head><meta charset="utf-8"><title>Fee decisions FY ${nxt}</title><style>body{font-family:Arial,Helvetica,sans-serif;color:#2B2118;margin:36px;font-size:12px}h1{font-size:20px;margin:0 0 4px;color:#5C462B}h2{font-size:13px;margin:22px 0 6px;color:#5C462B;text-transform:uppercase;letter-spacing:.06em}.sub{color:#8A7A6A;margin-bottom:14px}.tiles{display:flex;gap:10px;flex-wrap:wrap}.t{border:1px solid #E6E0D6;border-radius:6px;padding:8px 12px;min-width:120px}.t b{display:block;font-size:18px;color:#00A9CE}table{border-collapse:collapse;width:100%;margin-top:6px}th,td{border-bottom:1px solid #E6E0D6;padding:5px 6px;text-align:left;vertical-align:top}th{font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#8A7A6A}.n{text-align:right;font-family:Menlo,Consolas,monospace}p{line-height:1.45}@media print{body{margin:18px}}</style></head><body>
<h1>${esc(DISTRICT_CONFIG.name)} · Program fee decisions for FY ${nxt}</h1><div class=sub>Prepared ${new Date().toLocaleDateString()} from FY ${currentFY} actuals${d.all.length?` · ${d.all.length} programs`:""}${locked?` · adopted ${new Date(adopt.at).toLocaleDateString()}`:" · draft"}</div>
<div class=tiles><div class=t><b>${d.dec.length} of ${d.all.length}</b>fees decided</div><div class=t><b>${d.approved}</b>approved</div><div class=t><b>${d.inc}</b>increases</div><div class=t><b>${d.hold}</b>holds</div><div class=t><b>${d.dcr}</b>decreases</div><div class=t><b>${d.sunset}</b>sunset reviews</div><div class=t><b>${(d.impact>=0?"+":"")+fmt$0(d.impact)}</b>revenue impact if enrollment holds</div></div>
<h2>How fees are set</h2><p>Each program's fee is measured against its full cost: direct expenses plus ${Math.round(cfg.adminOverhead*100)}% administration, a share of full time staff time, and $${cfg.facilityRate} per facility hour.  Programs that benefit the whole community are intentionally subsidized; programs that benefit individuals are priced to recover ${"100% to 150%"} of cost by category.  No fee rises more than ${Math.round(cfg.feeStepCap*100)}% in a year, large changes are phased over up to ${cfg.feePhaseYears} years, and a program that cannot reach its target in that time goes to a sunset review instead of a higher price.  ${d.vol} programs below target are being treated as enrollment problems rather than price problems.</p>
<h2>Largest changes by revenue impact</h2><table><tr><th>Program</th><th>Area</th><th class=n>FY ${currentFY}</th><th class=n>FY ${nxt}</th><th class=n>Change</th><th class=n>Impact</th><th>Reason</th></tr>${rowsHtml||"<tr><td colspan=7>No decisions yet.</td></tr>"}</table><div class=sub style="margin-top:6px">* revenue per participant where no fee is entered</div>
<h2>By area</h2><table><tr><th>Area</th><th class=n>Programs</th><th class=n>Decided</th><th class=n>Approved</th><th class=n>Impact</th></tr>${areaHtml}</table>
</body></html>`;
    const w=window.open("","_blank"); if(!w){ flash("Allow pop ups to print the summary"); return; } w.document.write(html); w.document.close(); setTimeout(()=>{ try{ w.print(); }catch(e){} },300);
  }

  const thSt = (col) => ({ padding:"7px 8px", textAlign:"left", fontSize:"11px", fontWeight:700, letterSpacing:"0.06em", textTransform:"uppercase",
    color: sortCol===col?"#00A9CE":"#5C462B", cursor:col?"pointer":"default", whiteSpace:"nowrap", userSelect:"none", background:"#F8F6F2", borderBottom:"2px solid rgba(92,70,43,0.12)" });
  function Arr({col}){ if(sortCol!==col) return <span style={{color:"#ccc",marginLeft:2}}>↕</span>; return <span style={{color:"#00A9CE",marginLeft:2}}>{sortDir==="asc"?"↑":"↓"}</span>; }

  const esc = v=>{const s=String(v??"");return s.includes(",")||s.includes('"')||s.includes("\n")?`"${s.replace(/"/g,'""')}"`:`${s}`;};
  function download(name,lines){ const blob=new Blob([lines.join("\n")],{type:"text/csv"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=name; a.click(); URL.revokeObjectURL(url); }
  function exportAnalysis(){
    const headers=["Program","Area","Staff","Service Category",`Fee FY ${currentFY} (R)`,`Fee FY ${currentFY} (OOD)`,"Rev/Participant","Enrollment","Revenue","Total Cost","CR%","Fill %","Waitlist","Target CR","Suggested Fee","Suggested OOD","Fee basis","Market fee","$ Change","Reason","Fee at target floor","Years to target","Floor needs (enrollment)",`Fee FY ${nxt} (R)`,`Fee FY ${nxt} (OOD)`,"Contractual","Comment","Revenue impact","Data Flags"];
    const dataRows=rows.map(r=>[r.p.name||"",r.p.area||"",r.p.staff_name||"",r.p.service_category||"",
      r.currentFee>0?r.currentFee.toFixed(2):"", r.currentOOD>0?r.currentOOD.toFixed(2):"",
      r.revPerPart!=null?r.revPerPart.toFixed(2):"", r.cr.enrollment||0, Math.round(r.cr.revenue||0), Math.round(r.cr.total||0),
      r.hasActuals?(r.crPct*100).toFixed(1)+"%":"", r.fillRate!=null?Math.round(r.fillRate*100)+"%":"", r.waitlist||"", r.target?r.target.label:"",
      r.suggestedFee!=null?r.suggestedFee.toFixed(2):(r.sugReason==="above-ceiling"||r.sugReason==="in-range-hold"?"hold":""),
      r.suggestedOOD!=null?r.suggestedOOD.toFixed(2):"", r.feeBasis||"", r.marketFee>0?r.marketFee.toFixed(2):"",
      r.dollarChange!=null?(r.dollarChange>=0?"+":"")+r.dollarChange.toFixed(2):"", reasonText(r.sugReason),
      r.sug&&r.sug.targetFee!=null?r.sug.targetFee.toFixed(2):"", r.sug&&r.sug.yearsToTarget!=null?r.sug.yearsToTarget:(r.sugReason==="below-floor"?1:""),
      r.breakEven!=null?r.breakEven:"",
      r.feeNext!=null?r.feeNext.toFixed(2):"", r.feeNextOOD!=null?r.feeNextOOD.toFixed(2):"", r.contractual?"X":"", r.note,
      r.impact!=null?Math.round(r.impact):"", r.flags.filter(f=>f.warn).map(f=>f.text).join("; ")].map(esc).join(","));
    download(`${DISTRICT_CONFIG.reportPrefix}-Fee-Analysis-FY${currentFY}.csv`,[headers.join(","),...dataRows]);
  }
  // Same shape as the district's Master Fee Report: a block per area, then
  // Program · Budgeted for this FY · Budgeted for next FY · Contractual · Comments
  function exportBoard(){
    const lines=[];
    const groups={}; rows.forEach(r=>{ const k=r.p.area||"No area"; (groups[k]=groups[k]||[]).push(r); });
    Object.keys(groups).sort().forEach(k=>{
      lines.push([k,`Budgeted for 20${currentFY.slice(0,2)}-${currentFY.slice(3)}`,`Budgeted for 20${nxt.slice(0,2)}-${nxt.slice(3)}`,"Contractual","Comments"].map(esc).join(","));
      groups[k].sort((a,b)=>(a.p.name||"").localeCompare(b.p.name||"")).forEach(r=>{
        lines.push([r.p.name||"", feePair(r.currentFee||null,r.currentOOD||null), feePair(r.feeNext,r.feeNextOOD), r.contractual?"X":"", r.note].map(esc).join(","));
      });
      lines.push("");
    });
    download(`${DISTRICT_CONFIG.reportPrefix}-Master-Fee-Report-FY${nxt}.csv`,lines);
  }

  if (!currentFY) return <div className="p-8 text-center" style={{color:"#A09080"}}>No active programs found.</div>;

  return (
    <div className="p-4 space-y-4">
      <div className="rounded p-4 text-white" style={{background:"#5C462B"}}>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest mb-0.5" style={{color:"rgba(255,255,255,0.6)"}}>Manager report · FY {currentFY} results → FY {nxt} fees</div>
            <div className="text-xl font-black">Master Fee Report</div>
            <div className="text-xs mt-1 max-w-2xl" style={{color:"rgba(255,255,255,0.75)"}}>
              This year's results and the formula's suggestion on the left; next year's decision on the right, saved as you type.  Click a program name for the math.
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <label className="text-xs font-bold flex items-center gap-2" style={{color:"rgba(255,255,255,0.85)"}}>Results FY
              <select value={currentFY} onChange={e=>setFySel(e.target.value)} className="text-xs rounded px-2 py-1.5" style={{color:"#3d2b1a",background:"#fff",border:"none"}}>{fyOptions.map(o=><option key={o} value={o}>{o}</option>)}</select>
            </label>
            <button onClick={()=>setView(view==="summary"?"report":"summary")} className="text-xs font-bold px-3 py-2 rounded" style={{background:view==="summary"?"#fff":"rgba(255,255,255,0.15)",color:view==="summary"?"#5C462B":"#fff",border:"1px solid rgba(255,255,255,0.3)"}} title="A one page summary for the board: totals, the largest changes and the method">
              {view==="summary"?"← Back to the report":"Board summary"}
            </button>
            {canApprove&&!locked&&(
              <button onClick={()=>{ if(!confirmAdopt){ setConfirmAdopt(true); setTimeout(()=>setConfirmAdopt(false),6000); return; } setAdopted(true); }} className="text-xs font-bold px-3 py-2 rounded" style={{background:confirmAdopt?"#E35205":"#84BD00",color:"#fff",border:"none"}} title="Marks next year's fees as adopted by the board and locks every decision on this report.">
                {confirmAdopt?`Click again: lock FY ${nxt}`:`Mark FY ${nxt} adopted`}
              </button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-4 mt-3 pt-3 flex-wrap" style={{borderTop:"1px solid rgba(255,255,255,0.15)"}}>
          <button onClick={exportBoard} className="text-xs font-bold" style={{background:"none",border:"none",color:"#fff",padding:0,cursor:"pointer",textDecoration:"underline"}}>⬇ Board layout CSV (FY {nxt})</button>
          <button onClick={exportAnalysis} className="text-xs font-bold" style={{background:"none",border:"none",color:"rgba(255,255,255,0.8)",padding:0,cursor:"pointer",textDecoration:"underline"}}>⬇ Full analysis CSV</button>
          {msg&&<span className="text-xs font-bold px-2 py-1 rounded ml-auto" style={{background:"#EEF5E0",color:"#4A6B00"}}>{msg}</span>}
        </div>
      </div>

      {locked&&(
        <div className="rounded p-3 flex items-center gap-3 flex-wrap text-xs" style={{background:"#EEF5E0",border:"1px solid #C7DE9B",color:"#4A6B00"}}>
          <span className="font-bold">🔒 FY {nxt} fees adopted by the board on {new Date(adopt.at).toLocaleDateString()}{adopt.by?` (recorded by ${adopt.by})`:""}.  Decisions are locked.</span>
          {canApprove&&<button onClick={()=>setAdopted(false)} className="ml-auto text-xs font-bold px-2 py-1 rounded" style={{background:"#fff",color:"#8A5E00",border:"1px solid #F6D58A"}}>Unlock</button>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          {label:"Programs",        value:String(rows.length),                 color:"#00A9CE", sub:`${fmt$0(totalRevenue)} revenue this FY`},
          {label:"Below floor",     value:String(belowFloor),                  color:belowFloor>0?"#E35205":"#4A6B00", sub:[volumeN>0?`${volumeN} volume problems`:null, sunsetN>0?`${sunsetN} sunset review`:null].filter(Boolean).join(" · ")||"need an increase"},
          {label:"Decided",         value:`${decidedN} of ${rows.length}`,      color:decidedN===rows.length&&rows.length>0?"#4A6B00":"#5C462B", sub:needReasonN>0?`${needReasonN} need a reason`:"next FY fee entered"},
          {label:"Approved",        value:`${approvedN} of ${decidedN}`,        color:decidedN>0&&approvedN===decidedN?"#4A6B00":"#5C462B", sub:locked?"adopted and locked":"of decided fees"},
          {label:"Revenue impact",  value:(impactTotal>=0?"+":"")+fmt$0(impactTotal), color:impactTotal>=0?"#4A6B00":"#E35205", sub:"if enrollment holds"},
        ].map(s=>(
          <div key={s.label} className="rounded p-3" style={{background:"#fff",border:"1px solid rgba(92,70,43,0.12)"}}>
            <div className="text-xs uppercase font-bold tracking-wide" style={{color:"#8A7A6A"}}>{s.label}</div>
            <div className="text-2xl font-black leading-tight mt-1" style={{color:s.color}}>{s.value}</div>
            {s.sub&&<div className="text-xs mt-0.5" style={{color:"#A09080"}}>{s.sub}</div>}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-3 items-center">
        {[
          {label:"Area",       val:filterArea, set:setFilterArea,  opts:["All",...areas]},
          {label:"Category",   val:filterCat,  set:setFilterCat,   opts:["All",...cats]},
        ].map(f=>(
          <label key={f.label} className="flex items-center gap-1 text-xs font-bold" style={{color:"#5C462B"}}>{f.label}:
            <select value={f.val} onChange={e=>f.set(e.target.value)} className="ml-1 text-xs border rounded px-2 py-1" style={{borderColor:"rgba(92,70,43,0.25)",color:"#3d2b1a",background:"#fff"}}>
              {f.opts.map(o=><option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        ))}
        <label className="flex items-center gap-1 text-xs font-bold" style={{color:"#5C462B"}}>Show:
          <select value={filterFlag} onChange={e=>setFilterFlag(e.target.value)} className="ml-1 text-xs border rounded px-2 py-1" style={{borderColor:"rgba(92,70,43,0.25)",color:"#3d2b1a",background:"#fff"}}>
            <option value="All">All programs</option>
            <option value="undecided">Still to decide</option>
            <option value="decided">Decided</option>
            <option value="raise">Needs an increase</option>
            <option value="sunset">Sunset review (target out of reach)</option>
            <option value="volume">Volume problem (under {Math.round(DISTRICT_CONFIG.lowFillRate*100)}% full)</option>
            <option value="needs-reason">Decided, reason required</option>
            <option value="unapproved">Decided, awaiting approval</option>
            <option value="approved">Approved</option>
            <option value="needs-attention">Needs data check ⚠</option>
            <option value="clean">Complete data only</option>
          </select>
        </label>
        <label className="flex items-center gap-1 text-xs font-bold" style={{color:"#5C462B"}}>Group:
          <select value={groupBy} onChange={e=>setGroupBy(e.target.value)} className="ml-1 text-xs border rounded px-2 py-1" style={{borderColor:"rgba(92,70,43,0.25)",color:"#3d2b1a",background:"#fff"}}>
            <option value="area">By area (board layout)</option>
            <option value="category">By service category</option>
            <option value="none">No grouping</option>
          </select>
        </label>
        {(filterArea!=="All"||filterCat!=="All"||filterFlag!=="All")&&(
          <button onClick={()=>{setFilterArea("All");setFilterCat("All");setFilterFlag("All");}} className="text-xs font-bold px-2 py-1 rounded" style={{background:"rgba(227,82,5,0.08)",color:"#E35205",border:"1px solid rgba(227,82,5,0.2)"}}>Clear</button>
        )}
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <span className="text-xs" style={{color:"#A09080"}}>{needsCheck} need a data check</span>
          {!locked&&<button onClick={fillAllUndecided} className="text-xs font-bold px-2.5 py-1 rounded" style={{background:confirmFill?"#E35205":"#fff",color:confirmFill?"#fff":"#007A99",border:"1px solid rgba(0,169,206,0.4)"}} title="Fills next FY fee with the suggested fee for every undecided row in this view that has clean data.  You can still change any of them.">
            {confirmFill?"Click again to confirm":"Fill undecided with suggested"}
          </button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-3 text-xs" style={{color:"#6B5744"}}>
        <span><span style={{color:"#E35205",fontWeight:700}}>●</span> Raise to floor</span>
        <span><span style={{color:"#007A99",fontWeight:700}}>●</span> 3% increase</span>
        <span><span style={{color:"#4A6B00",fontWeight:700}}>●</span> Hold</span>
        <span><span style={{color:"#8A5E00",fontWeight:700}}>●</span> Volume problem</span>
        <span><span style={{color:"#B42318",fontWeight:700}}>●</span> Sunset review</span>
        <span><span style={{color:"#8A5E00",fontWeight:700}}>●</span> Subsidized</span>
        <span><span style={{color:"#D0C8C0",fontWeight:700}}>●</span> No actuals</span>
        <span className="ml-2" style={{color:"#A09080"}}>Cap {Math.round(policyFY.feeStepCap*100)}%/yr · phase in {policyFY.feePhaseYears} yrs · ${DISTRICT_CONFIG.feeStep} price points</span>
      </div>

      {view==="summary"&&(()=>{
        const d=summaryData(); const cfg=getFyConfig(currentFY);
        const tile=(v,l)=><div className="rounded p-3 text-center" style={{background:"#fff",border:"1px solid rgba(92,70,43,0.12)"}}><div className="text-lg font-black" style={{color:"#00A9CE"}}>{v}</div><div className="text-xs" style={{color:"#8A7A6A"}}>{l}</div></div>;
        return (
          <div className="rounded p-4 space-y-4" style={{background:"#FBFAF7",border:"1px solid rgba(92,70,43,0.12)"}}>
            <div className="flex items-start gap-3 flex-wrap">
              <div>
                <div className="text-base font-black" style={{color:"#5C462B"}}>Program fee decisions for FY {nxt}</div>
                <div className="text-xs" style={{color:"#8A7A6A"}}>From FY {currentFY} actuals · {d.all.length} programs · {locked?`adopted ${new Date(adopt.at).toLocaleDateString()}`:"draft"}</div>
              </div>
              <button onClick={printSummary} className="ml-auto text-xs font-bold px-3 py-1.5 rounded" style={{background:"#5C462B",color:"#fff",border:"none",cursor:"pointer"}}>🖨 Print / save as PDF</button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
              {tile(`${d.dec.length} of ${d.all.length}`,"fees decided")}{tile(String(d.approved),"approved")}{tile(String(d.inc),"increases")}{tile(String(d.hold),"holds")}{tile(String(d.dcr),"decreases")}{tile(String(d.sunset),"sunset reviews")}{tile((d.impact>=0?"+":"")+fmt$0(d.impact),"revenue impact if enrollment holds")}
            </div>
            <div className="text-xs leading-relaxed" style={{color:"#3d2b1a"}}>
              <b>How fees are set.</b>  Each program's fee is measured against its full cost: direct expenses plus {Math.round(cfg.adminOverhead*100)}% administration, a share of full time staff time, and ${cfg.facilityRate} per facility hour.  Programs that benefit the whole community are intentionally subsidized; programs that benefit individuals are priced to recover 100% to 150% of cost by category.  No fee rises more than {Math.round(cfg.feeStepCap*100)}% in a year, large changes are phased over up to {cfg.feePhaseYears} years, and a program that cannot reach its target in that time goes to a sunset review instead of a higher price.  {d.vol} programs below target are being treated as enrollment problems rather than price problems.
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"#5C462B"}}>Largest changes by revenue impact</div>
              <table style={{width:"100%",borderCollapse:"collapse",fontSize:"12px",background:"#fff"}}>
                <thead><tr style={{color:"#8A7A6A",fontSize:"10px",textTransform:"uppercase"}}><th style={{textAlign:"left",padding:"6px"}}>Program</th><th style={{textAlign:"left",padding:"6px"}}>Area</th><th style={{textAlign:"right",padding:"6px"}}>FY {currentFY}</th><th style={{textAlign:"right",padding:"6px"}}>FY {nxt}</th><th style={{textAlign:"right",padding:"6px"}}>Change</th><th style={{textAlign:"right",padding:"6px"}}>Impact</th><th style={{textAlign:"left",padding:"6px"}}>Reason</th></tr></thead>
                <tbody>{d.largest.length===0&&<tr><td colSpan={7} style={{padding:"10px",color:"#A09080"}}>No decisions yet.</td></tr>}{d.largest.map(r=>{const c=d.chg(r);return <tr key={r.p.id} style={{borderTop:"1px solid #EFEAE2"}}><td style={{padding:"6px",fontWeight:600}}>{r.p.name}</td><td style={{padding:"6px"}}>{r.p.area}</td><td style={{padding:"6px",textAlign:"right",fontFamily:"monospace"}}>{r.currentFee>0?fmt$(r.currentFee):(r.revPerPart!=null?fmt$(r.revPerPart)+"*":"")}</td><td style={{padding:"6px",textAlign:"right",fontFamily:"monospace"}}>{fmt$(r.feeNext)}</td><td style={{padding:"6px",textAlign:"right",fontFamily:"monospace"}}>{c!=null?(c>0?"+":"")+Math.round(c*100)+"%":""}</td><td style={{padding:"6px",textAlign:"right",fontFamily:"monospace",color:(r.impact||0)>=0?"#4A6B00":"#E35205"}}>{((r.impact||0)>=0?"+":"")+fmt$0(r.impact||0)}</td><td style={{padding:"6px",color:"#5C462B"}}>{r.note||reasonText(r.sugReason)}</td></tr>;})}</tbody>
              </table>
              <div className="text-xs mt-1" style={{color:"#A09080"}}>* revenue per participant where no fee is entered</div>
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"#5C462B"}}>By area</div>
              <table style={{width:"100%",borderCollapse:"collapse",fontSize:"12px",background:"#fff"}}>
                <thead><tr style={{color:"#8A7A6A",fontSize:"10px",textTransform:"uppercase"}}><th style={{textAlign:"left",padding:"6px"}}>Area</th><th style={{textAlign:"right",padding:"6px"}}>Programs</th><th style={{textAlign:"right",padding:"6px"}}>Decided</th><th style={{textAlign:"right",padding:"6px"}}>Approved</th><th style={{textAlign:"right",padding:"6px"}}>Impact</th></tr></thead>
                <tbody>{d.byArea.map(a=><tr key={a.area} style={{borderTop:"1px solid #EFEAE2"}}><td style={{padding:"6px",fontWeight:600}}>{a.area}</td><td style={{padding:"6px",textAlign:"right",fontFamily:"monospace"}}>{a.n}</td><td style={{padding:"6px",textAlign:"right",fontFamily:"monospace"}}>{a.decided}</td><td style={{padding:"6px",textAlign:"right",fontFamily:"monospace"}}>{a.approved}</td><td style={{padding:"6px",textAlign:"right",fontFamily:"monospace",color:a.impact>=0?"#4A6B00":"#E35205"}}>{(a.impact>=0?"+":"")+fmt$0(a.impact)}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        );
      })()}
      {view!=="summary"&&(
      <div className="rounded" style={{border:"1px solid rgba(92,70,43,0.12)",overflowX:"auto",background:"#fff"}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:"13px",tableLayout:"fixed",minWidth:"860px"}}>
          <colgroup>
            <col style={{width:"22%"}}/>
            <col style={{width:"9%"}}/><col style={{width:"9%"}}/><col style={{width:"10%"}}/><col style={{width:"10%"}}/>
            <col style={{width:"15%"}}/>
            <col style={{width:"9%"}}/><col style={{width:"9%"}}/><col style={{width:"7%"}}/>
          </colgroup>
          <thead>
            <tr>
              <th style={{...thSt(null),borderBottom:"none",paddingBottom:0}}/>
              <th colSpan={4} style={{...thSt(null),borderBottom:"none",paddingBottom:2,color:"#8A7A6A",textAlign:"center"}}>This year · FY {currentFY}</th>
              <th style={{...thSt(null),borderBottom:"none",paddingBottom:2,color:"#8A7A6A",textAlign:"center"}}>Recommendation</th>
              <th colSpan={3} style={{...thSt(null),borderBottom:"none",paddingBottom:2,background:"#EEF5E0",color:"#4A6B00",textAlign:"center"}}>Your decision · FY {nxt}</th>
            </tr>
            <tr>
              <th style={{...thSt("name"),whiteSpace:"normal"}}      onClick={()=>toggleSort("name")}>Program<Arr col="name"/></th>
              <th style={{...thSt("currentFee"),whiteSpace:"normal"}}onClick={()=>toggleSort("currentFee")}>Resident fee<Arr col="currentFee"/></th>
              <th style={{...thSt(null),whiteSpace:"normal"}}>Out of district</th>
              <th style={{...thSt("revPerPart"),whiteSpace:"normal"}}onClick={()=>toggleSort("revPerPart")} title="Actual revenue divided by actual enrollment">Rev per person<Arr col="revPerPart"/></th>
              <th style={{...thSt("cr"),whiteSpace:"normal"}}        onClick={()=>toggleSort("cr")}>Cost recovery{compareOn&&<span style={{fontWeight:400,color:"#8A5E00"}}> / prop.</span>}<Arr col="cr"/></th>
              <th style={{...thSt("suggested"),whiteSpace:"normal"}} onClick={()=>toggleSort("suggested")}>Suggested fee<Arr col="suggested"/></th>
              <th style={{...thSt("next"),background:"#EEF5E0",whiteSpace:"normal"}} onClick={()=>toggleSort("next")}>Resident fee<Arr col="next"/></th>
              <th style={{...thSt(null),background:"#EEF5E0",whiteSpace:"normal"}}>Out of district</th>
              <th style={{...thSt(null),background:"#EEF5E0",whiteSpace:"normal",textAlign:"center"}} title="Run by an outside contractor">Contr.</th>
            </tr>
          </thead>
          <tbody>
            {rows.length===0&&<tr><td colSpan={9} style={{padding:"24px",textAlign:"center",color:"#A09080"}}>No programs match.  Try clearing filters.</td></tr>}
            {rows.map((row,i)=>{
              const {p,cr,hasActuals,revPerPart,crPct,target,currentFee,currentOOD,suggestedFee,sugReason,dollarChange,flags,warnCount,feeNext,feeNextOOD,decided,impact,nextCR,contractual,note}=row;
              const accentColor = sugReason==="no-data"?"#D0C8C0":sugReason==="below-floor"||sugReason==="phased"?"#E35205":sugReason==="volume"?"#8A5E00":sugReason==="beyond-cap"?"#B42318":sugReason==="in-range"?"#007A99":sugReason==="above-ceiling"||sugReason==="in-range-hold"?"#4A6B00":sugReason==="subsidy"?"#8A5E00":"#A09080";
              const sugWord = sugReason==="below-floor"?"Raise to floor":sugReason==="phased"?`Year 1 of ${row.sug.yearsToTarget} toward $${row.sug.targetFee.toLocaleString()}`:sugReason==="volume"?`Volume problem: ${Math.round((row.fillRate||0)*100)}% full. Small step only; floor fee is $${row.sug.targetFee.toLocaleString()}. Fix enrollment first.`:sugReason==="beyond-cap"?`Capped step. Floor is $${row.sug.targetFee.toLocaleString()}, ${row.sug.yearsToTarget} years away. Sunset review.`:sugReason==="in-range"?"3% increase":sugReason==="in-range-hold"?"a $5 step would pass the ceiling":sugReason==="above-ceiling"?"already above the target band":sugReason==="subsidy"?"no increase by policy":"";
              const demandWord = row.sug&&row.sug.demand?`Waitlist ${row.waitlist} at ${Math.round((row.fillRate||0)*100)}% full: demand is there, consider a section too.`:"";
              const noDataCell = <span style={{color:"#C8B8A8",fontStyle:"italic",fontSize:"12px"}}>No data</span>;
              const isOpen = expanded===p.id;
              const gk=groupKey(row); const showGroup=groupBy!=="none"&&(i===0||groupKey(rows[i-1])!==gk);
              const rowBg=isOpen?"#F2F9FB":i%2===0?"#ffffff":"#FBFAF7";
              const nextBg=isOpen?"#EAF4F7":decided?"#F1F7E4":"#F7FAEF";
              const cell={padding:"10px 6px",verticalAlign:"middle",borderBottom:"none"};
              const nextTd={...cell,background:nextBg};
              const crColor=!hasActuals?"#C8B8A8":(target?(crPct>=target.lo?"#4A6B00":"#E35205"):(crPct>=1?"#4A6B00":"#E35205"));
              return (
                <React.Fragment key={p.id}>
                {showGroup&&(
                  <tr><td colSpan={9} style={{padding:"8px 10px",fontSize:"12px",fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",color:"#5C462B",background:"#F3EFE8",borderTop:"1px solid rgba(92,70,43,0.15)"}}>
                    {gk} <span style={{fontWeight:400,color:"#A09080",textTransform:"none",letterSpacing:0}}>· {(n=>`${n} program${n===1?"":"s"}`)(rows.filter(r=>groupKey(r)===gk).length)} · {rows.filter(r=>groupKey(r)===gk&&r.decided).length} decided · {rows.filter(r=>groupKey(r)===gk&&r.approved).length} approved{(c=>c>0?<span style={{color:"#E35205"}}> · {c} need a reason</span>:null)(rows.filter(r=>groupKey(r)===gk&&r.needsReason).length)}</span>
                  </td></tr>
                )}
                <tr style={{background:rowBg}}>
                  <td rowSpan={2} style={{...cell,fontWeight:600,color:"#3d2b1a",borderLeft:`4px solid ${accentColor}`,cursor:"pointer",verticalAlign:"top",borderBottom:"1px solid rgba(92,70,43,0.10)"}}
                      title={isOpen?"Hide the math":"Show the math behind this row"} onClick={()=>setExpanded(isOpen?null:p.id)}>
                    <div style={{display:"flex",alignItems:"flex-start",gap:6}}>
                      <span style={{color:"#00A9CE",fontSize:"10px",marginTop:4}}>{isOpen?"▼":"▶"}</span>
                      <div style={{minWidth:0}}>
                        <div style={{fontSize:"14px",lineHeight:1.25}}>{p.name}{warnCount>0&&<span title={`${warnCount} data issue${warnCount>1?"s":""} — open the row`} style={{marginLeft:6,fontSize:"11px",fontWeight:700,color:"#8A5E00"}}>⚠{warnCount}</span>}</div>
                        <div style={{fontSize:"11px",fontWeight:400,color:"#A09080",marginTop:2}}>{[p.season,groupBy!=="area"?p.area:null].filter(Boolean).join(" · ")}</div>
                        {target&&<div style={{fontSize:"11px",fontWeight:600,color:"#8A7A6A",marginTop:2}}>Target {target.label}</div>}
                      </div>
                    </div>
                  </td>
                  <td style={cell}>
                    <FeeInline value={currentFee>0?currentFee:null} placeholder="—" width={60} onSave={v=>savePatch(p.id,{fee:v||0})} title="This year's resident fee"/>
                    {row.feeBasis!=="per participant"&&<div style={{fontSize:"10px",color:"#8A7A6A",marginTop:2}}>{row.feeBasis}</div>}
                    {row.hist.slice(0,2).map(h=><div key={h.fy} style={{fontSize:"10px",color:"#A09080",marginTop:1,whiteSpace:"nowrap"}} title={`FY ${h.fy}: fee and cost recovery`}>{h.fy}: {h.fee>0?fmt$(h.fee):"—"}{h.cr!=null?` · ${fmtPct(h.cr)}`:""}</div>)}
                    {row.lastChanged&&row.lastChanged!==currentFY&&<div style={{fontSize:"10px",color:"#8A5E00",marginTop:1}}>same since {row.lastChanged}</div>}
                  </td>
                  <td style={cell}><FeeInline value={currentOOD>0?currentOOD:null} placeholder="—" width={60} onSave={v=>savePatch(p.id,{fee_ood:v})} title="This year's out of district fee"/></td>
                  <td style={{...cell,fontFamily:"monospace",fontSize:"13px",color:"#00A9CE",fontWeight:600}}>{revPerPart!=null?fmt$(revPerPart):noDataCell}</td>
                  <td style={{...cell,fontFamily:"monospace",fontSize:"14px",fontWeight:700,color:crColor}}>
                    {hasActuals?fmtPct(crPct):noDataCell}
                    {row.propCR!=null&&<div style={{fontSize:"11px",fontWeight:600,color:"#8A5E00"}} title="Proposed method">{fmtPct(row.propCR)}</div>}
                    {hasActuals&&<div style={{fontSize:"11px",fontWeight:600,fontFamily:DISTRICT_CONFIG.fontFamily,color:row.fillRate==null?"#C8B8A8":row.fillRate<DISTRICT_CONFIG.lowFillRate?"#8A5E00":row.fillRate>=DISTRICT_CONFIG.highFillRate?"#4A6B00":"#8A7A6A",whiteSpace:"nowrap"}} title="Enrollment ÷ capacity, and the waitlist">
                      {row.fillRate!=null?`${Math.round(row.fillRate*100)}% full`:`${cr.enrollment} enrolled`}{row.waitlist>0?` · wait ${row.waitlist}`:""}{row.fillRate==null&&row.capacity===0?" · no capacity":""}
                    </div>}
                  </td>
                  <td style={cell}>
                    <div style={{fontFamily:"monospace",fontSize:"14px",fontWeight:700,color:accentColor,whiteSpace:"nowrap"}}>
                      {!hasActuals?noDataCell:suggestedFee!=null?fmt$(suggestedFee):<span style={{color:"#A09080",fontWeight:400,fontFamily:"inherit",fontSize:"13px"}}>{sugReason==="subsidy"?"Subsidized":"Hold"}</span>}
                      {warnCount>0&&suggestedFee!=null&&<span style={{fontSize:"10px",color:"#8A5E00",marginLeft:4,fontWeight:400,fontFamily:"inherit"}}>verify</span>}
                    </div>
                    {hasActuals&&sugWord&&<div style={{fontSize:"11px",color:accentColor,fontWeight:600,whiteSpace:"normal",lineHeight:1.3}}>{sugWord}</div>}
                    {row.suggestedOOD!=null&&<div style={{fontSize:"11px",color:"#8A7A6A"}}>OOD {fmt$(row.suggestedOOD)}</div>}
                    {!decided&&hasActuals&&target&&!target.expectSubsidy&&["volume","phased","beyond-cap","below-floor"].includes(sugReason)&&(()=>{const be=breakEvenEnrollment(currentFee>0?currentFee:revPerPart,target,cr);return be?<div style={{fontSize:"11px",color:"#8A7A6A",whiteSpace:"normal"}} title="Enrollment that reaches the floor at today's fee, holding cost where it is">Or {be} enrolled at today's fee{row.capacity>0?` (room for ${row.capacity})`:""}</div>:null;})()}
                    {demandWord&&<div style={{fontSize:"11px",color:"#007A99",whiteSpace:"normal",lineHeight:1.3}}>{demandWord}</div>}
                    {row.aboveMarket&&<div style={{fontSize:"11px",color:"#B42318",fontWeight:600,whiteSpace:"normal"}}>Above market: nearby districts charge about {fmt$(row.marketFee)}</div>}
                    {dollarChange!=null&&<div style={{fontSize:"11px",color:dollarChange>0?"#E35205":dollarChange<0?"#4A6B00":"#A09080"}}>{(dollarChange>=0?"+":"")+fmt$(dollarChange)}{!(currentFee>0)?" vs rev per person":" vs this year"}</div>}
                  </td>
                  <td style={nextTd}><FeeInline value={feeNext} placeholder="—" width={60} disabled={locked} onSave={v=>savePatch(p.id,(v!=null&&!(feeNextOOD>0))?{fee_next:v,fee_next_nonres:oodFeeFor(v,p.area)}:{fee_next:v})} title="Next year's resident fee.  Out of district fills in by the district rule when blank."/></td>
                  <td style={nextTd}><FeeInline value={feeNextOOD} placeholder="—" width={60} disabled={locked} onSave={v=>savePatch(p.id,{fee_next_nonres:v})} title="Next year's out of district fee"/></td>
                  <td style={{...nextTd,textAlign:"center"}}>
                    <input type="checkbox" checked={contractual} disabled={locked} onChange={e=>savePatch(p.id,{fee_contractual:e.target.checked})} title="Contractual program" style={{width:16,height:16,cursor:locked?"not-allowed":"pointer"}}/>
                  </td>
                </tr>
                <tr style={{background:rowBg,borderBottom:isOpen?"none":"1px solid rgba(92,70,43,0.10)"}}>
                  <td colSpan={5} style={{padding:"0 8px 10px 8px",verticalAlign:"middle"}}>
                    <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                      {(()=>{const st=!decided?["To decide","#F3EFE8","#8A7A6A"]:row.needsReason?["Reason required","#FDECEA","#B42318"]:row.approved?["Approved","#EEF5E0","#4A6B00"]:["Proposed","#FFF4DC","#8A5E00"];return <span style={{fontSize:"11px",fontWeight:800,letterSpacing:"0.04em",textTransform:"uppercase",padding:"3px 8px",borderRadius:"999px",background:st[1],color:st[2]}}>{st[0]}</span>;})()}
                      {!locked&&suggestedFee!=null&&!decided&&<button onClick={()=>useSuggested(row)} style={{fontSize:"12px",fontWeight:700,color:"#fff",background:"#00A9CE",border:"none",borderRadius:"3px",padding:"4px 10px",cursor:"pointer"}}>Use suggested {fmt$(suggestedFee)}</button>}
                      {!locked&&!decided&&(currentFee>0||revPerPart!=null)&&<button onClick={()=>holdCurrent(row)} style={{fontSize:"12px",fontWeight:700,color:"#4A6B00",background:"#fff",border:"1px solid rgba(74,107,0,0.4)",borderRadius:"3px",padding:"4px 10px",cursor:"pointer"}}>Hold at this year's fee</button>}
                      {decided&&!row.approved&&row.proposedBy&&<span style={{fontSize:"11px",color:"#8A7A6A"}}>by {row.proposedBy}{row.proposedAt?` · ${new Date(row.proposedAt).toLocaleDateString()}`:""}</span>}
                      {row.approved&&<span style={{fontSize:"11px",color:"#8A7A6A"}}>by {row.approvedBy}{row.approvedAt?` · ${new Date(row.approvedAt).toLocaleDateString()}`:""}</span>}
                      {row.needsReason&&<span style={{fontSize:"11px",color:"#B42318"}} title={`This fee is ${Math.round(row.departure*100)}% away from the suggestion.`}>{Math.round(row.departure*100)}% from the suggestion: write the reason in the board comment</span>}
                      {canApprove&&!locked&&decided&&!row.approved&&!row.needsReason&&<button onClick={()=>approveRow(row,true)} style={{fontSize:"12px",fontWeight:700,color:"#fff",background:"#4A6B00",border:"none",borderRadius:"3px",padding:"4px 10px",cursor:"pointer"}}>Approve</button>}
                      {canApprove&&!locked&&row.approved&&<button onClick={()=>approveRow(row,false)} style={{fontSize:"11px",color:"#8A7A6A",background:"none",border:"none",cursor:"pointer",textDecoration:"underline"}}>undo</button>}
                      <button onClick={()=>setExplainId(explainId===p.id?null:p.id)} style={{fontSize:"11px",color:"#007A99",background:"none",border:"none",cursor:"pointer",textDecoration:"underline"}} title="Two or three plain sentences a staff member can use with a participant or in the brochure">Explain</button>
                      {saving===p.id&&<span style={{fontSize:"11px",color:"#A09080"}}>saving…</span>}
                      <span style={{marginLeft:"auto",display:"inline-flex",alignItems:"center",gap:6,fontSize:"11px",color:"#8A7A6A"}} title="What nearby districts charge for a comparable program, and where that came from">
                        Market
                        <FeeInline value={row.marketFee>0?row.marketFee:null} placeholder="—" width={56} onSave={v=>savePatch(p.id,{market_fee:v})} title="Comparable fee at nearby districts"/>
                        <FeeInline value={p.market_note||""} text placeholder="who / when" width={110} onSave={v=>savePatch(p.id,{market_note:v})}/>
                      </span>
                    </div>
                  </td>
                  <td colSpan={3} style={{padding:"0 8px 10px 8px",background:nextBg,verticalAlign:"middle"}}>
                    <FeeInline value={note} text placeholder={row.needsReason?"Reason required: why this fee differs from the suggestion":"Board comment: why the fee changes or holds"} width="100%" disabled={locked} danger={row.needsReason} onSave={v=>savePatch(p.id,{fee_note:v})}/>
                    {decided&&(
                      <div style={{fontSize:"11px",marginTop:4,display:"flex",gap:10,flexWrap:"wrap"}}>
                        <span style={{color:"#8A7A6A"}}>Revenue impact <b style={{fontFamily:"monospace",color:impact==null?"#A09080":impact>0?"#4A6B00":impact<0?"#E35205":"#A09080"}}>{impact!=null?(impact>=0?"+":"")+fmt$0(impact):"—"}</b></span>
                        {nextCR!=null&&<span style={{color:"#8A7A6A"}} title="Cost recovery next year if enrollment holds and cost grows 3%">Next year CR <b style={{fontFamily:"monospace"}}>{fmtPct(nextCR)}</b></span>}
                        {row.breakEven!=null&&target&&!target.expectSubsidy&&<span style={{color:row.capacity>0&&row.breakEven>row.capacity?"#B42318":"#8A7A6A"}} title="Enrollment needed to reach the target floor at this fee, holding cost where it is">Floor needs <b style={{fontFamily:"monospace"}}>{row.breakEven}</b>{row.capacity>0?` of ${row.capacity} capacity`:" enrolled"}{row.capacity>0&&row.breakEven>row.capacity?" (more than the room holds)":""}</span>}
                      </div>
                    )}
                  </td>
                </tr>
                {explainId===p.id&&(
                  <tr style={{background:rowBg}}>
                    <td colSpan={9} style={{padding:"0 16px 12px 16px"}}>
                      <div className="rounded p-3 flex items-start gap-3" style={{background:"#F8F6F2",border:"1px solid rgba(92,70,43,0.15)"}}>
                        <div style={{flex:1,fontSize:"13px",color:"#3d2b1a",lineHeight:1.5}}>{explainRow(row)}</div>
                        <button onClick={()=>{ try{ navigator.clipboard.writeText(explainRow(row)); flash("Copied"); }catch(e){} }} className="text-xs font-bold px-2.5 py-1 rounded shrink-0" style={{background:"#00A9CE",color:"#fff",border:"none",cursor:"pointer"}}>Copy</button>
                      </div>
                    </td>
                  </tr>
                )}
                {isOpen&&(
                  <tr style={{borderBottom:"1px solid rgba(92,70,43,0.12)"}}>
                    <td colSpan={9} style={{padding:0}}>
                      <FeeMathPanel p={{...p}} cr={cr} target={target} currentFee={currentFee} revPerPart={revPerPart} suggestedFee={suggestedFee} sugReason={sugReason} flags={flags} sug={row.sug}/>
                      {onOpenProgram&&(
                        <div className="px-4 pb-3" style={{background:"#FBFAF7"}}>
                          <button onClick={()=>onOpenProgram(p)} className="text-xs font-bold" style={{color:"#00A9CE",background:"none",border:"none",padding:0,cursor:"pointer"}}>Open program → fix the data or see the 3 year fee path on the Pricing tab</button>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      )}

      <div className="text-xs space-y-1" style={{color:"#A09080"}}>
        <div><b>Workflow.</b>  Anyone with manager access proposes a fee by typing it or using the suggestion; the row records who and when.  A fee more than {Math.round(DISTRICT_CONFIG.feeReasonThreshold*100)}% from the suggestion needs a board comment before it can be approved.  Approvers ({DISTRICT_CONFIG.feeApprovers.map(a=>a.replace(/\b\w/g,c=>c.toUpperCase())).join(", ")}) approve each row; changing an approved fee clears the approval.  "Mark adopted" after the board vote locks the year.  "Board summary" is the one page version, and "Explain" writes the plain language note for any program.</div>
        <div><b>How to use it.</b>  Work one area at a time.  For each program: check the ⚠ flags if any, look at CR% against the target band and the suggested fee, then type next year's fee (or click "use suggested" / "hold"), tick Contractual if an outside instructor runs it, and write the one line comment the board will read.  When every row in an area is decided, export the board layout CSV; it matches the Master Fee Report columns (program, this year's fee, next year's fee, contractual, comments) block by block.</div>
        <div>Suggested fee rule: resident fees land on ${DISTRICT_CONFIG.feeStep} price points and out of district follows the district rule (× {DISTRICT_CONFIG.oodRatio}, at most ${DISTRICT_CONFIG.oodMaxPremium} more; rentals × {DISTRICT_CONFIG.rentalOodRatio}).  Below the target floor and under {Math.round(DISTRICT_CONFIG.lowFillRate*100)}% full → a volume problem: one small step, fix enrollment first.  Below the target floor otherwise → the fee that reaches the floor, but never more than {Math.round(policyFY.feeStepCap*100)}% above this year's fee in one year.  When the floor is further away than that, the suggestion is this year's capped step and the row says how many years the path takes.  If the path is longer than {policyFY.feePhaseYears} years the program is marked Sunset review: pricing alone will not get it there, so it goes to the four test review (redesign, partner, reduce cost, or divest) rather than being priced out of reach.  Both numbers are set in Formula Config.  Inside the band → 3% inflation increase, capped at the ceiling.  Above the ceiling → hold.  Subsidized categories (Open Access, Community Events) never get an increase.  When a fee is entered, the suggestion scales that fee by the gap between today's cost recovery and the target (fee × target ÷ CR), so a per class, per week or per season fee is handled the same way; with no fee entered it uses revenue per participant.  "→ CR" next to a decided fee is next year's cost recovery if enrollment holds and cost grows 3%.</div>
        <div>Rev/part is actual revenue divided by actual enrollment.  For a flat fee program it should match the fee; a gap means discounts, several price points, or a stale fee.  Impact is this year's revenue scaled by the fee change (next fee ÷ this year's fee, or ÷ rev/part when no fee is entered), minus this year's revenue; it assumes enrollment holds.  Umbrella programs with no actuals of their own use the totals from their individual classes.</div>
        {compareOn&&<div style={{color:"#8A5E00"}}>The smaller amber figure under CR% is the proposed method (Guide & Resources → Formula Config → step 5).  It is a preview only; targets and suggested fees still use the current method until a manager adopts it.</div>}
      </div>
    </div>
  );
}

// Manager view of the staff growth requirement: who earmarked what, whether it has
// run or grown, points earned against the target, by fiscal year with history.
function growthRowsFor(programs, fy){
  const cfg=getFyConfig(fy);
  const live=programs.filter(p=>!p.is_archived&&!p.is_deleted&&p.year===fy&&p.goal_type);
  const byStaff={};
  live.forEach(p=>{
    const pa=withUmbrellaActuals(p);
    const cur=parseInt(pa.act_enrollment)||0;
    const baseline=parseInt(p.goal_baseline)||0;
    const growth=p.goal_type==="growth"&&baseline>0&&cur>0?cur/baseline-1:null;
    const target=p.goal_type==="growth"&&baseline>0?growthTarget(baseline,cfg):null;
    const met=p.goal_type==="new"?cur>0:(target!=null&&cur>0&&cur>=target);
    const status=p.goal_type==="new"?(cur>0?"Ran":"Not run yet"):(baseline<=0?"No baseline":cur<=0?"No actuals yet":met?"Met":"Short");
    const item={p,cur,baseline,growth,met,status,target};
    const key=(p.staff_name||"Unassigned").trim();
    (byStaff[key]=byStaff[key]||{staff:key,items:[],points:0,newN:0,growthN:0}).items.push(item);
    if(met) byStaff[key].points+=1;
    if(p.goal_type==="new") byStaff[key].newN+=1; else byStaff[key].growthN+=1;
  });
  return {cfg, rows:Object.values(byStaff).sort((a,b)=>a.staff.localeCompare(b.staff))};
}
function GrowthGoalsTab({programs, onOpenProgram}){
  // The requirement starts with FY 26-27; earlier years are not tracked
  const GOAL_START="26-27";
  const fys=useMemo(()=>[...new Set(programs.filter(p=>!p.is_archived&&!p.is_deleted).map(p=>p.year).filter(y=>y&&y>=GOAL_START))].sort(),[programs]);
  const current=(()=>{const d=new Date();const y=d.getMonth()>=DISTRICT_CONFIG.fyStartMonth?d.getFullYear():d.getFullYear()-1;return `${String(y).slice(-2)}-${String(y+1).slice(-2)}`;})();
  const [fy,setFy]=useState(fys.includes(current)?current:(fys[fys.length-1]||current));
  const {cfg,rows}=useMemo(()=>growthRowsFor(programs,fy),[programs,fy]);
  // Every staff member with a program this year, so people with nothing earmarked show up too
  const allStaff=useMemo(()=>[...new Set(programs.filter(p=>!p.is_archived&&!p.is_deleted&&p.year===fy).map(p=>(p.staff_name||"").trim()).filter(Boolean))].sort(),[programs,fy]);
  const missing=allStaff.filter(sn=>!rows.some(r=>r.staff===sn));
  const history=useMemo(()=>fys.map(y=>{const g=growthRowsFor(programs,y);return {fy:y,cfg:g.cfg,byStaff:Object.fromEntries(g.rows.map(r=>[r.staff,r.points]))};}),[programs,fys]);
  const histStaff=[...new Set(history.flatMap(h=>Object.keys(h.byStaff)))].sort();
  const metN=rows.filter(r=>r.points>=cfg.growthGoalPoints).length;
  const esc=v=>{const t=String(v??"");return /[",\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;};
  function exportCSV(){
    const lines=[["Staff","Program","Type","Baseline","Target","Current enrollment","Growth","Status","Counts","Note"].join(",")];
    rows.forEach(r=>r.items.forEach(it=>lines.push([r.staff,it.p.name,it.p.goal_type==="new"?"New program":"Growth program",it.baseline||"",it.target||"",it.cur||"",it.growth!=null?Math.round(it.growth*100)+"%":"",it.status,it.met?"1":"0",it.p.goal_note||""].map(esc).join(","))));
    const blob=new Blob([lines.join("\n")],{type:"text/csv"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`${DISTRICT_CONFIG.reportPrefix}-Growth-Goals-FY${fy}.csv`;a.click();
  }
  const pill=(ok,text,warn=false)=><span className="text-xs font-bold px-2 py-0.5 rounded" style={{background:ok?"#EEF5E0":warn?"#FFF4DC":"#F3EFE8",color:ok?"#4A6B00":warn?"#8A5E00":"#6B5744"}}>{text}</span>;
  return (
    <div className="p-4 space-y-4">
      <div className="rounded p-4 text-white flex items-start justify-between gap-4 flex-wrap" style={{background:"#5C462B"}}>
        <div>
          <div className="text-xs font-bold uppercase tracking-widest mb-0.5" style={{color:"rgba(255,255,255,0.6)"}}>Manager view · FY {fy}</div>
          <div className="text-lg font-black">Growth Goals</div>
          <div className="text-xs mt-1 max-w-2xl" style={{color:"rgba(255,255,255,0.75)"}}>
            Every program staff member is expected to do at least {cfg.growthGoalPoints} of these a year, in any mix: launch a new program that runs, or grow a current program past its growth bar.  The bar depends on last year's size: {growthBarSummary(cfg)}.  Staff earmark the programs on the program record (Info tab).  Everything here comes from the program actuals, so it updates as actuals are entered.  Tracking starts with FY {GOAL_START}.
          </div>
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          <label className="text-xs font-bold flex items-center gap-2" style={{color:"rgba(255,255,255,0.8)"}}>Fiscal year
            <select value={fy} onChange={e=>setFy(e.target.value)} className="text-xs rounded px-2 py-1" style={{color:"#3d2b1a"}}>{fys.map(y=><option key={y} value={y}>FY {y}</option>)}</select>
          </label>
          <button onClick={exportCSV} className="text-xs font-bold px-3 py-2 rounded" style={{background:"rgba(255,255,255,0.15)",color:"#fff",border:"1px solid rgba(255,255,255,0.3)"}}>⬇ CSV</button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          {label:"Staff with earmarks",value:`${rows.length} of ${allStaff.length}`,color:"#00A9CE"},
          {label:"Requirement met",value:`${metN} of ${allStaff.length}`,color:metN===allStaff.length&&allStaff.length>0?"#4A6B00":"#E35205",sub:`${cfg.growthGoalPoints} needed each`},
          {label:"New programs",value:String(rows.reduce((a,r)=>a+r.newN,0)),color:"#5C462B",sub:`${rows.reduce((a,r)=>a+r.items.filter(i=>i.p.goal_type==="new"&&i.met).length,0)} have run`},
          {label:"Growth programs",value:String(rows.reduce((a,r)=>a+r.growthN,0)),color:"#5C462B",sub:`${rows.reduce((a,r)=>a+r.items.filter(i=>i.p.goal_type==="growth"&&i.met).length,0)} at target or better`},
        ].map(s=>(
          <div key={s.label} className="rounded p-3 text-center" style={{background:"#fff",border:"1px solid rgba(92,70,43,0.12)"}}>
            <div className="text-xs uppercase font-bold tracking-wide mb-0.5" style={{color:"#5C462B"}}>{s.label}</div>
            <div className="text-base font-black" style={{color:s.color}}>{s.value}</div>
            {s.sub&&<div className="text-xs" style={{color:"#A09080"}}>{s.sub}</div>}
          </div>
        ))}
      </div>
      {rows.length===0&&<div className="rounded p-6 text-center text-sm" style={{background:"#fff",border:"1px solid rgba(92,70,43,0.12)",color:"#A09080"}}>Nobody has earmarked a program for FY {fy} yet.  Staff do it on the program's Info tab: "Counts toward my growth goal."</div>}
      <div className="space-y-3">
        {rows.map(r=>{
          const ok=r.points>=cfg.growthGoalPoints;
          return (
            <div key={r.staff} className="rounded overflow-hidden" style={{background:"#fff",border:"1px solid rgba(92,70,43,0.12)",borderLeft:`4px solid ${ok?"#84BD00":"#E35205"}`}}>
              <div className="px-4 py-2.5 flex items-center gap-3 flex-wrap" style={{background:"#F8F6F2"}}>
                <div className="text-sm font-bold" style={{color:"#3d2b1a"}}>{r.staff}</div>
                {pill(ok,ok?`Met: ${r.points} of ${cfg.growthGoalPoints}`:`${r.points} of ${cfg.growthGoalPoints} so far`,!ok)}
                <div className="text-xs" style={{color:"#8A7A6A"}}>{r.newN} new · {r.growthN} growth</div>
              </div>
              <table style={{width:"100%",borderCollapse:"collapse",fontSize:"13px"}}>
                <thead><tr style={{color:"#8A7A6A",fontSize:"11px",textTransform:"uppercase",letterSpacing:"0.06em"}}>
                  <th style={{textAlign:"left",padding:"6px 16px",fontWeight:700}}>Program</th><th style={{textAlign:"left",padding:"6px 8px",fontWeight:700}}>Type</th><th style={{textAlign:"right",padding:"6px 8px",fontWeight:700}}>Baseline</th><th style={{textAlign:"right",padding:"6px 8px",fontWeight:700}}>Target</th><th style={{textAlign:"right",padding:"6px 8px",fontWeight:700}}>Now</th><th style={{textAlign:"right",padding:"6px 8px",fontWeight:700}}>Growth</th><th style={{textAlign:"left",padding:"6px 8px",fontWeight:700}}>Status</th><th style={{textAlign:"left",padding:"6px 8px",fontWeight:700}}>What they are doing</th>
                </tr></thead>
                <tbody>
                  {r.items.map(it=>(
                    <tr key={it.p.id} style={{borderTop:"1px solid rgba(92,70,43,0.08)"}}>
                      <td style={{padding:"8px 16px",fontWeight:600,color:"#3d2b1a"}}>
                        {onOpenProgram?<button onClick={()=>onOpenProgram(it.p)} style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer",fontWeight:600,textAlign:"left"}}>{it.p.name}</button>:it.p.name}
                        <div className="text-xs font-normal" style={{color:"#A09080"}}>{it.p.season} · {it.p.area}</div>
                      </td>
                      <td style={{padding:"8px"}}>{it.p.goal_type==="new"?"New program":"Growth"}</td>
                      <td style={{padding:"8px",textAlign:"right",fontFamily:"monospace"}}>{it.p.goal_type==="growth"?(it.baseline||"—"):"—"}</td>
                      <td style={{padding:"8px",textAlign:"right",fontFamily:"monospace"}}>{it.target??"—"}</td>
                      <td style={{padding:"8px",textAlign:"right",fontFamily:"monospace",fontWeight:700}}>{it.cur||"—"}</td>
                      <td style={{padding:"8px",textAlign:"right",fontFamily:"monospace",fontWeight:700,color:it.growth==null?"#A09080":it.met?"#4A6B00":it.growth>=0?"#8A5E00":"#E35205"}}>{it.growth!=null?(it.growth>=0?"+":"")+Math.round(it.growth*100)+"% ("+(it.cur-it.baseline>=0?"+":"")+(it.cur-it.baseline)+")":"—"}</td>
                      <td style={{padding:"8px"}}>{pill(it.met,it.status,!it.met&&(it.status==="Short"))}</td>
                      <td style={{padding:"8px",color:"#5C462B"}}>{it.p.goal_note||""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      {missing.length>0&&(
        <div className="rounded p-3 text-xs" style={{background:"#FFF8E6",border:"1px solid #F6D58A",color:"#8A5E00"}}>
          <b>No earmarks yet for FY {fy}:</b> {missing.join(", ")}
        </div>
      )}
      {history.length>1&&(
        <div className="rounded overflow-hidden" style={{background:"#fff",border:"1px solid rgba(92,70,43,0.12)"}}>
          <div className="px-4 py-2.5 text-xs font-bold uppercase tracking-widest" style={{background:"#F8F6F2",color:"#5C462B"}}>Year by year · completed out of needed</div>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:"13px"}}>
            <thead><tr style={{color:"#8A7A6A",fontSize:"11px",textTransform:"uppercase"}}><th style={{textAlign:"left",padding:"6px 16px"}}>Staff</th>{history.map(h=><th key={h.fy} style={{textAlign:"center",padding:"6px 8px"}}>FY {h.fy}</th>)}</tr></thead>
            <tbody>{histStaff.map(sn=>(
              <tr key={sn} style={{borderTop:"1px solid rgba(92,70,43,0.08)"}}>
                <td style={{padding:"6px 16px",fontWeight:600,color:"#3d2b1a"}}>{sn}</td>
                {history.map(h=>{const pts=h.byStaff[sn];return <td key={h.fy} style={{textAlign:"center",padding:"6px 8px",fontFamily:"monospace",fontWeight:700,color:pts==null?"#C8B8A8":pts>=h.cfg.growthGoalPoints?"#4A6B00":"#E35205"}}>{pts==null?"—":`${pts} of ${h.cfg.growthGoalPoints}`}</td>;})}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="text-xs" style={{color:"#A09080"}}>Rules: a new program counts the year it first runs with actual enrollment above zero.  A growth program counts when actual enrollment reaches its bar ({growthBarSummary(cfg)}), so a class of 10 needs {growthTarget(10,cfg)}, a program of 40 needs {growthTarget(40,cfg)}, and a program of 120 needs {growthTarget(120,cfg)}.  The baseline is last year's actual enrollment for the same program; staff can type it if there is no record for last year.  How many are needed and the growth percent are set per fiscal year in Formula Config.</div>
    </div>
  );
}

function Reference({isManager,db,programs,staffName,onOpenProgram=null,onConfigChanged=null}) {
  const [sec,setSec] = useState("start");
  const workload = [
    {activity:"Program planning & management", pct:"50-60%"},
    {activity:"Meetings / admin",              pct:"15-20%"},
    {activity:"Marketing / outreach",          pct:"10-15%"},
    {activity:"Strategic work / projects",     pct:"10-15%"},
  ];
  const svcTargets = [
    {cat:"Open Access",                       target:"100% Subsidy",           bg:"#FDF0E6",text:"#E35205"},
    {cat:"Community Events",                  target:"80-100% Subsidy",        bg:"#FDF0E6",text:"#E35205"},
    {cat:"Specialty Events",                  target:"0-5% Subsidy",           bg:"#fef9c3",text:"#854d0e"},
    {cat:"Beg. / Intro. Activities",          target:"100% Cost Recovery",     bg:"#EEF5E0",text:"#4A6B00"},
    {cat:"Drop In Activities",                target:"100-105% Cost Recovery", bg:"#EEF5E0",text:"#4A6B00"},
    {cat:"Childcare Services",                target:"110-130% Cost Recovery", bg:"#d1fae5",text:"#065f46"},
    {cat:"Intermediate / Adv. Activities",    target:"110-130% Cost Recovery", bg:"#d1fae5",text:"#065f46"},
    {cat:"Private / Semi-Private Activities", target:"130-150% Cost Recovery", bg:"#a7f3d0",text:"#007A99"},
    {cat:"Specialized Activities",            target:"130-150% Cost Recovery", bg:"#a7f3d0",text:"#007A99"},
    {cat:"Rentals",                           target:"130-150% Cost Recovery", bg:"#a7f3d0",text:"#007A99"},
    {cat:"Retail & Consumables",              target:"130-150% Cost Recovery", bg:"#a7f3d0",text:"#007A99"},
  ];
  const tiers = [
    {label:"Tier 1 - Always Tracked",color:"#5C462B",items:[
      {m:"Fill Rate",           d:"Percent of available spots filled",       w:"Quarterly"},
      {m:"Cost Recovery",       d:"Revenue divided by total program cost",   w:"Quarterly"},
      {m:"Net Profit / (Loss)", d:"Revenue minus total program cost",        w:"Quarterly"},
      {m:"Participation Trend", d:"Growing, stable, or declining over time", w:"Quarterly"},
      {m:"Status",              d:"Healthy, Monitor, or Needs Redesign",     w:"Quarterly"},
    ]},
    {label:"Tier 2 - Participation",color:"#ffffff",items:[
      {m:"Total Enrollment",         d:"Number of registered participants",      w:"As needed"},
      {m:"Waitlist Volume",          d:"Demand beyond capacity",                 w:"As needed"},
      {m:"Waitlist Conversion Rate", d:"Percent of waitlisted who enroll",       w:"As needed"},
      {m:"Retention Rate",           d:"Percent who return to a future session", w:"As needed"},
      {m:"Cancellation Rate",        d:"Registrants who drop before start",      w:"As needed"},
    ]},
    {label:"Tier 2 - Financial",color:"#ffffff",items:[
      {m:"Margin %",                   d:"Surplus divided by revenue",               w:"As needed"},
      {m:"Revenue per Participant",    d:"Revenue divided by enrolled participants", w:"As needed"},
      {m:"Revenue per Program Hour",   d:"Revenue earned per scheduled hour",        w:"As needed"},
      {m:"Direct Cost per Participant",d:"Direct costs divided by enrollment",       w:"As needed"},
    ]},
    {label:"Tier 2 - Operational / Space",color:"#ffffff",items:[
      {m:"Participant to Staff Ratio", d:"Enrollment relative to staffing",            w:"As needed"},
      {m:"Facility Utilization Rate",  d:"Extent to which a space is booked or used", w:"As needed"},
      {m:"Prime Time Usage Rate",      d:"Use during high demand periods",             w:"As needed"},
      {m:"Revenue per Facility Hour",  d:"Financial productivity of space",            w:"As needed"},
    ]},
    {label:"Tier 2 - Quality / Innovation",color:"#ffffff",items:[
      {m:"NPS",                        d:"Likelihood participants recommend the program", w:"As needed"},
      {m:"Participant Satisfaction",   d:"Program quality score",                        w:"As needed"},
      {m:"Pilot Success Rate",         d:"Pilot met participation and financial targets", w:"As needed"},
      {m:"New Program Retention Rate", d:"Whether pilots continue or return",            w:"As needed"},
    ]},
  ];
  return (
    <div className="bg-white overflow-hidden" style={{borderRadius:"4px",border:"1px solid rgba(92,70,43,0.15)"}}>
      <div className="flex border-b border-slate-100 overflow-x-auto">
        {[
          {id:"start",label:"🚀 Getting Started"},
          {id:"standards",label:"District Standards"},
          {id:"kpis",label:"Program Types & Guide"},
          {id:"philosophy",label:"🏛 Philosophy"},
          {id:"guide",label:"Dashboard Guide"},
          {id:"training",label:"📋 Training Guide"},
          {id:"setup",label:"📐 How to Set Up Programs"},
          {id:"capacity",label:"🧮 Capacity Calculator"},
          {id:"redesign",label:"🔄 Redesign Ideas"},
          {id:"allocation",label:"💰 Allocation Calculator"},
          {id:"clubhouse",label:"🏫 Clubhouse Allocation"},
          {id:"feereport",label:"📈 Master Fee Report"},
          ...(isManager?[{id:"growth",label:"🌱 Growth Goals"},{id:"fyconfig",label:"⚙️ Formula Config"},{id:"access",label:"🔑 Staff Access"}]:[]),
        ].map(s=>(
          <button key={s.id} onClick={()=>setSec(s.id)}
            className={`px-5 py-3 text-sm font-semibold whitespace-nowrap border-b-2 transition ${sec===s.id?"font-semibold":"border-transparent text-slate-700 hover:text-slate-700"}`}
            style={sec===s.id?{borderColor:"#00A9CE",color:"#00A9CE"}:{color:"#6B5744"}}>{s.label}</button>
        ))}
      </div>
      {sec==="start"&&(
        <div className="p-5 space-y-6">
          {/* Header */}
          <div className="rounded p-6 text-white" style={{background:"#5C462B"}}>
            <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"rgba(255,255,255,0.7)"}}>Welcome to the</div>
            <div className="text-2xl font-black mb-2">{DISTRICT_CONFIG.shortName+" Recreation Program Dashboard"}</div>
            <div className="text-sm mb-4" style={{color:"rgba(255,255,255,0.8)"}}>Everything you need to get started. The full training guide, Q&A, and reference materials are in the other tabs.</div>
          </div>

          {/* 4 steps */}
          <div>
            <div className="text-xs font-bold uppercase tracking-widest mb-3" style={{color:"#5C462B",letterSpacing:"0.12em"}}>The 4 Things You Need to Do</div>
            <div className="space-y-3">
              {[
                {n:"1",title:"Log in",desc:"You're already in. Your name was your login. If your programs don't appear, check the staff filter on the Programs tab or reach out to your supervisor.",color:"#00A9CE"},
                {n:"2",title:"Enter your programs",desc:"Click the Programs tab, then + Add Program at the top right. Enter program name, area, season, year, and program type. Do this for each program — the goal is the last two years entered by May 1. Use the Copy button to duplicate a previous season and save time.",color:"#00A9CE"},
                {n:"3",title:"Fill in budgeted data at the start of each season",desc:"Once a program is created, open it → Budgeted tab. Enter: Program Type, Capacity, Budgeted Enrollment, Budgeted Revenue, and any direct costs from Incode. Takes about 5 minutes.",color:"#5C462B"},
                {n:"4",title:"Enter actuals within 2 weeks of season end",desc:"Open the program → Actuals tab. Update: Actual Enrollment, Actual Revenue, and actual costs. That's it — the dashboard updates automatically.",color:"#5C462B"},
              ].map(s=>(
                <div key={s.n} className="flex gap-4 p-4 rounded" style={{background:"#ffffff",border:"1px solid rgba(92,70,43,0.12)"}}>
                  <div className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-black shrink-0" style={{background:s.color}}>{s.n}</div>
                  <div>
                    <div className="font-bold text-slate-700 text-sm">{s.title}</div>
                    <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">{s.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* What the numbers mean */}
          <div>
            <div className="text-xs font-bold uppercase tracking-widest mb-3" style={{color:"#5C462B",letterSpacing:"0.12em"}}>What the Numbers Mean</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                {label:"Fill Rate",formula:"Enrollment ÷ Capacity",target:"70%+ = Healthy",color:"#00A9CE",desc:"How full the program was. Target is 70% or above."},
                {label:"Cost Recovery",formula:"Revenue ÷ Total Cost",target:"Depends on classification",color:"#5C462B",desc:"How much of the program's true cost is covered by revenue. Revenue programs should be at or above 100%."},
                {label:"Status",formula:"Healthy / Monitor / Needs Redesign",target:"Calculated automatically",color:"#84BD00",desc:"Based on fill rate and cost recovery. Healthy = meeting targets. Monitor = watch it. Needs Redesign = action required."},
              ].map(m=>(
                <div key={m.label} className="p-4 rounded" style={{background:"#ffffff",border:"1px solid rgba(92,70,43,0.12)"}}>
                  <div className="font-bold text-sm mb-1" style={{color:m.color}}>{m.label}</div>
                  <div className="text-xs font-mono bg-slate-50 rounded px-2 py-1 mb-2">{m.formula}</div>
                  <div className="text-xs text-slate-500 leading-relaxed">{m.desc}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Resources */}
          <div>
            <div className="text-xs font-bold uppercase tracking-widest mb-3" style={{color:"#5C462B",letterSpacing:"0.12em"}}>Everything Else Is in the Other Tabs</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[
                {tab:"📋 Training Guide",      sec:"training",  desc:"Full walkthrough of every field, every tab, and what everything means. Start here if you have a question."},
                {tab:"🧮 Capacity Calculator", sec:"capacity",  desc:"Enter your room size or staff count to get an NRPA/ACSM-backed capacity estimate for any program type."},
                {tab:"🔄 Redesign Ideas",      sec:"redesign",  desc:"26 research-backed strategies when a program needs a change — with full context and NRPA/IPRA citations."},
                {tab:"📋 Program Review",      sec:"review",    desc:"The formal review process for Continue, Redesign, or Sunset decisions. Required before any major program change."},
                {tab:"District Standards",     sec:"standards", desc:"Workload percentages, cost recovery targets, service level targets, and district KPI definitions."},
                {tab:"Program Types & Guide",  sec:"kpis",      desc:"What each program type means, its default workload %, and how the cost formula applies to it."},
              ].map(r=>(
                <button key={r.tab} onClick={()=>setSec(r.sec)}
                  className="flex gap-3 p-3 rounded text-left w-full transition hover:opacity-80"
                  style={{background:"#F8F7F4",border:"1px solid rgba(92,70,43,0.10)",cursor:"pointer"}}>
                  <div className="shrink-0 text-sm font-bold" style={{color:"#00A9CE",minWidth:"140px"}}>{r.tab} →</div>
                  <div className="text-xs text-slate-500 leading-relaxed">{r.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Common questions teaser */}
          <div className="rounded p-4" style={{background:"rgba(0,169,206,0.06)",border:"1px solid rgba(0,169,206,0.15)"}}>
            <div className="text-xs font-bold uppercase tracking-widest mb-2" style={{color:"#00A9CE",letterSpacing:"0.10em"}}>Common First Questions</div>
            <div className="space-y-2">
              {[
                {q:"How do I add a program?",a:"Click the + Add Program button at the top right. Fill in the program name, area, season, year, and program type. You can duplicate a program from a previous season using the Copy button to save time."},
                {q:"Do I need to enter every program every season?",a:"Yes, but the Copy button on each program card lets you duplicate last season's record so you only need to update the numbers."},
                  {q:"What if I run a year-round program — do I enter it every season?",a:"No. Select All Year as the season and enter it once per year. Do your budgeted entry at the start of the year and your actuals entry at year-end."},
                {q:"Can I enter 0 on the waitlist?",a:"Yes — 0 means you confirmed there is no waitlist. Leaving it blank means you didn't check. They mean different things."},
                {q:"My numbers look bad. What happens?",a:"Nothing automatic. Data surfaces a conversation — it doesn't make decisions. If a program shows Needs Redesign, that starts a review, not a cut."},
              ].map(r=>(
                <div key={r.q} className="text-xs">
                  <span className="font-semibold text-slate-700">Q: {r.q} </span>
                  <span className="text-slate-500">{r.a}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {sec==="standards"&&(
        <div className="p-5 space-y-8">
          <p className="text-sm text-slate-700">District standard assumption numbers to use consistently across all program cost worksheets.</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 p-4 space-y-1" style={{borderTop:"3px solid #00A9CE"}}>
              <div className="text-xs font-bold text-slate-700 uppercase tracking-widest">Facility Overhead</div>
              <div className="text-3xl font-black font-semibold">$3<span className="text-lg font-semibold text-slate-700">/hr</span></div>
              <div className="text-xs text-slate-700">Applied to all facility hours used</div>
            </div>
            <div className="rounded-lg border border-slate-200 p-4 space-y-1" style={{borderTop:"3px solid #00A9CE"}}>
              <div className="text-xs font-bold text-slate-700 uppercase tracking-widest">Annual FT Compensation</div>
              <div className="text-3xl font-black font-semibold">$97,700</div>
              <div className="text-xs text-slate-700">Salary + benefits for workload allocation</div>
            </div>
            <div className="rounded-lg border border-slate-200 p-4 space-y-1" style={{borderTop:"3px solid #64748b"}}>
              <div className="text-xs font-bold text-slate-700 uppercase tracking-widest">Admin Overhead Rate</div>
              <div className="text-3xl font-black font-semibold">10%</div>
              <div className="text-xs text-slate-700">Applied to total direct costs</div>
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white" style={{backgroundColor:"#00A9CE"}}>Staff Workload Allocation</div>
            <table className="w-full text-sm">
              <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                <th className="px-4 py-2 text-left font-semibold">Activity</th>
                <th className="px-4 py-2 text-left font-semibold">% of Time</th>
              </tr></thead>
              <tbody>{workload.map((r,i)=>(
                <tr key={r.activity} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"}`}>
                  <td className="px-4 py-3 font-semibold text-slate-800">{r.activity}</td>
                  <td className="px-4 py-3"><span className="inline-block bg-gray-200 text-slate-700 font-mono font-semibold text-xs px-2.5 py-1 rounded">{r.pct}</span></td>
                </tr>
              ))}</tbody>
            </table>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 text-xs text-slate-700">
              The remaining time (program delivery itself) is accounted for in the per-program workload % you assign in cost worksheets.
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider" style={{backgroundColor:"#00A9CE",color:"#5C462B"}}>Service Category Cost Recovery / Subsidy Targets</div>
            <table className="w-full text-sm">
              <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                <th className="px-4 py-2 text-left font-semibold">Service Category</th>
                <th className="px-4 py-2 text-left font-semibold">Target</th>
              </tr></thead>
              <tbody>{svcTargets.map((r,i)=>(
                <tr key={r.cat} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"}`}>
                  <td className="px-4 py-3 font-semibold text-slate-800">{r.cat}</td>
                  <td className="px-4 py-3"><span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold" style={{background:r.bg,color:r.text}}>{r.target}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
      {sec==="kpis"&&<ProgramGuideSection isManager={isManager} db={db}/>}

      {sec==="guide"&&(
        <div className="p-5 space-y-8">
          <div>
            <p className="text-sm text-slate-700">{isManager ? "This guide explains exactly how every number on the manager dashboard is calculated. Use it to understand what the data is telling you and where to focus attention." : "This guide explains how program performance is measured and what each metric means for your programs."}</p>
          </div>

          {/* ── Program Cost ── */}
          <GuideSection title="How Program Cost Is Calculated" accent="#00A9CE">
            <p className="text-sm text-slate-700 mb-4">Every program's total cost is built from four layers. Understanding these helps you know where cost is actually coming from.</p>
            <div className="space-y-3">
              {[
                {step:"1",label:"Direct Costs",color:"#5C462B",desc:"Personnel + Commodities + Contractuals + two custom cost lines (labeled per program). These are costs you enter directly on the program form."},
                {step:"2",label:"Admin Overhead (10%)",color:"#64748b",desc:"10% of direct costs is added automatically to account for district-level administrative support. You don't enter this — it's always applied."},
                {step:"3",label:"Allocated FT Staff Cost",color:"#ffffff",desc:"$97,700 × the program's workload %. This represents the portion of a full-time staff salary attributed to managing this program. If no Program Type is selected, this is $0 — which understates the real cost."},
                {step:"4",label:"Allocated Facility Cost",color:"#84BD00",desc:"$3/hr × the number of facility hours entered. This covers the shared cost of using district space."},
              ].map(r=>(
                <div key={r.step} className="flex gap-3 p-3 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0 mt-0.5" style={{backgroundColor:r.color}}>{r.step}</div>
                  <div>
                    <div className="text-sm font-bold text-slate-800">{r.label}</div>
                    <div className="text-xs text-slate-700 mt-0.5">{r.desc}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 p-3 rounded-lg bg-slate-800 text-slate-100 font-mono text-xs">
              Total Cost = Direct + (Direct × 10%) + ($97,700 × Workload%) + ($3 × Facility Hrs)
            </div>
          </GuideSection>

          {/* ── Fill Rate & Cost Recovery ── */}
          <GuideSection title="Fill Rate & Cost Recovery" accent="#00A9CE">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="p-4 rounded-lg border border-slate-200 space-y-2">
                <div className="text-sm font-bold text-slate-800">Fill Rate</div>
                <div className="p-2 rounded bg-slate-800 text-slate-100 font-mono text-xs">Actual Enrollment ÷ Actual Capacity</div>
                <p className="text-xs text-slate-700">How full the program was relative to available spots. A 70%+ fill rate is the district target for Healthy status. Below 60% triggers Needs Redesign.</p>
                <div className="text-xs text-slate-700 italic">Example: 18 enrolled ÷ 25 spots = 72% fill rate → Healthy</div>
              </div>
              <div className="p-4 rounded-lg border border-slate-200 space-y-2">
                <div className="text-sm font-bold text-slate-800">Cost Recovery</div>
                <div className="p-2 rounded bg-slate-800 text-slate-100 font-mono text-xs">Actual Revenue ÷ Total Program Cost</div>
                <p className="text-xs text-slate-700">What percentage of the program's total cost was covered by participant fees. 100% means break-even. Below 100% means the district subsidized the rest.</p>
                <div className="text-xs text-slate-700 italic">Example: $1,200 revenue ÷ $1,500 total cost = 80% recovery → district covered $300</div>
              </div>
            </div>
          </GuideSection>

          {/* ── Program Status ── */}
          <GuideSection title="Program Status Logic" accent="#00A9CE">
            <p className="text-sm text-slate-700 mb-3">Status is determined by fill rate and cost recovery together. It uses actual numbers when available, budgeted numbers when not.</p>
            <div className="space-y-2">
              {[
                {status:"Healthy",   color:"#84BD00", rule:"Fill rate ≥ 70% AND cost recovery ≥ 100%",        detail:"Program is well-attended and covering its costs. No action needed."},
                {status:"Monitor",   color:"#F6AB00", rule:"Fill rate 60–69.9%",                               detail:"Getting close to thresholds. Watch enrollment trends and consider light marketing or schedule adjustments."},
                {status:"Needs Redesign", color:"#E35205", rule:"Fill rate < 60% OR cost recovery < 50%",     detail:"Program is significantly underperforming on at least one dimension. Review pricing, format, timing, or consider discontinuing."},
              ].map(r=>(
                <div key={r.status} className="flex gap-3 p-3 rounded-lg border border-slate-100">
                  <div className="px-2 py-0.5 rounded text-xs font-bold text-white h-fit mt-0.5 shrink-0 whitespace-nowrap" style={{backgroundColor:r.color}}>{r.status}</div>
                  <div>
                    <div className="text-xs font-bold text-slate-700">{r.rule}</div>
                    <div className="text-xs text-slate-700 mt-0.5">{r.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </GuideSection>

          {/* ── Health Score — manager only ── */}
          {isManager&&<GuideSection title="Health Score (0–100)" accent="#00A9CE">
            <p className="text-sm text-slate-700 mb-3">A single composite number summarizing overall program inventory performance. Weighted across four dimensions:</p>
            <div className="space-y-2 mb-4">
              {[
                {weight:"35%", label:"Average Fill Rate",      desc:"Across all visible programs. Are people showing up? The most direct demand signal."},
                {weight:"35%", label:"Average Cost Recovery",  desc:"How well programs are meeting their financial targets. Capped at 200% so outliers don't skew the score."},
                {weight:"15%", label:"% of Programs Healthy",  desc:"What proportion of programs have Healthy status. Rewards a well-distributed portfolio, not just a few standouts."},
                {weight:"15%", label:"Net P/L Signal",         desc:"Is the portfolio generating a surplus or running a loss? Surplus = full credit, scales down proportionally for losses."},
              ].map(r=>(
                <div key={r.label} className="flex gap-3 p-3 bg-slate-50 rounded-lg border border-slate-100">
                  <div className="text-sm font-black text-slate-800 w-10 shrink-0">{r.weight}</div>
                  <div>
                    <div className="text-sm font-bold text-slate-800">{r.label}</div>
                    <div className="text-xs text-slate-700">{r.desc}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="p-3 rounded-lg bg-slate-800 text-slate-100 font-mono text-xs mb-3">
              Score = (min(avgCR, 2)/2 × 40) + (avgFill × 35) + (plSignal × 15) + (healthyPct × 10)
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs text-center">
              <div className="p-2 rounded-lg bg-green-50 border border-green-200"><span className="font-bold text-green-700">75–100</span><div className="text-slate-700 mt-0.5">Strong</div></div>
              <div className="p-2 rounded-lg bg-yellow-50 border border-yellow-200"><span className="font-bold text-yellow-700">50–74</span><div className="text-slate-700 mt-0.5">Developing</div></div>
              <div className="p-2 rounded-lg bg-red-50 border border-red-200"><span className="font-bold text-red-600">0–49</span><div className="text-slate-700 mt-0.5">Needs Attention</div></div>
            </div>
          </GuideSection>
          }

          {isManager&&<GuideSection title="Subsidy Burden ($)" accent="#E35205">
            <p className="text-sm text-slate-700 mb-3">The total dollar amount the district is subsidizing — i.e., the sum of all program deficits. Only programs that lost money contribute. Profitable programs do not offset losses here.</p>
            <div className="p-3 rounded-lg bg-slate-800 text-slate-100 font-mono text-xs mb-3">
              Subsidy Burden = Σ max(0, Total Cost − Revenue) for each program
            </div>
            <p className="text-sm text-slate-700 mb-2">This is intentional — it tells you the gross tax dollar commitment, not a net number. It answers the question: <span className="font-semibold italic">"How much are we spending beyond what participants pay?"</span></p>
            <div className="p-3 rounded-lg  border border-amber-200 text-xs text-amber-800">
              <span className="font-bold">NRPA benchmark:</span> The national average cost recovery for public parks & recreation is approximately 24.6%, meaning most agencies subsidize about 75 cents of every dollar of program cost. Your subsidy burden relative to total cost gives you your effective subsidy rate to compare against this benchmark.
            </div>
          </GuideSection>
          }

          {isManager&&<GuideSection title="Staff Workload Distribution" accent="#00A9CE">
            <p className="text-sm text-slate-700 mb-3">Shows how much of each staff member's estimated FT capacity is allocated to programs in the current view. It is based entirely on the <span className="font-semibold">Program Type</span> selected on each program's budget form.</p>
            <div className="rounded-lg border border-slate-200 overflow-hidden mb-4">
              <div className="px-4 py-2 bg-slate-800 text-slate-100 text-xs font-bold uppercase tracking-widest">Program Type Workload %</div>
              <table className="w-full text-xs">
                <thead><tr className="bg-slate-50 text-slate-700 uppercase tracking-wider">
                  <th className="px-4 py-2 text-left font-semibold">Program Type</th>
                  <th className="px-4 py-2 text-left font-semibold">Default %</th>
                  <th className="px-4 py-2 text-left font-semibold">FT $ Cost</th>
                  <th className="px-4 py-2 text-left font-semibold">When to use</th>
                </tr></thead>
                <tbody>{PROGRAM_TYPES.map((t,i)=>(
                  <tr key={t.label} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"}`}>
                    <td className="px-4 py-2 font-semibold text-slate-800">{t.label}</td>
                    <td className="px-4 py-2 text-slate-700 font-mono">{(t.pct*100).toFixed(1)}%</td>
                    <td className="px-4 py-2 text-slate-700 font-mono">${(97700*t.pct).toLocaleString(undefined,{maximumFractionDigits:0})}</td>
                    <td className="px-4 py-2 text-slate-700 leading-snug">{t.hint||""}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <div className="space-y-2 text-sm text-slate-700">
              <p>A staff member running 5 Small Programs (3% each) and 1 Large Event (5%) would show <span className="font-mono font-bold">20% allocated</span> — well within the 60% ceiling. The remaining 40% covers non-program time: planning, meetings, marketing, and strategic work.</p>
              <p className="font-semibold text-slate-800 mt-2">Multi-Site Supervisors (Clubhouse)</p>
              <p>A rec supervisor overseeing 11 clubhouse sites should select <span className="font-semibold">Production / Major Program</span> and use the <span className="font-semibold">Custom Workload %</span> field to set their actual portfolio allocation (e.g. 50% total). Do not use the default 10% per site — that would stack to 110% and overstate the cost. The individual site entries used for revenue and cost tracking can be left at a low type or 0% custom workload.</p>
              <p className="font-semibold text-slate-800 mt-2">Camp Supervisors</p>
              <p>Select <span className="font-semibold">Camp</span> and enter once per curriculum group (Day Camp, Specialty Camp, EC) — not per individual week. If one supervisor runs several camp types, use Custom % to reflect the combined effort.</p>
              <p className="font-bold font-medium mt-2">⚠ If a staff member shows 0% or unexpectedly low allocation, check that their programs have a Program Type selected in the Budgeted section.</p>
            </div>
          </GuideSection>
          }

          {isManager&&<GuideSection title="Revenue per Participant" accent="#00A9CE">
            <p className="text-sm text-slate-700 mb-3">The average revenue generated per enrolled participant. Useful for comparing pricing efficiency across areas.</p>
            <div className="p-3 rounded-lg bg-slate-800 text-slate-100 font-mono text-xs mb-3">
              Rev / Participant = Total Actual Revenue ÷ Total Actual Enrollment
            </div>
            <p className="text-sm text-slate-700">Areas significantly below the portfolio average may be underpriced for their service category. Areas well above average may be priced appropriately for higher-tier services (private lessons, specialized camps) — context matters. Use the Service Category Cost Recovery targets on the District Standards tab to validate.</p>
          </GuideSection>
          }

          <GuideSection title="Waitlist Demand (%)" accent="#00A9CE">
            <p className="text-sm text-slate-700 mb-3">Shows unmet demand as a percentage of total budgeted capacity.</p>
            <div className="p-3 rounded-lg bg-slate-800 text-slate-100 font-mono text-xs mb-3">
              Waitlist Demand % = Total Waitlist ÷ Total Budgeted Capacity
            </div>
            <p className="text-sm text-slate-700">A waitlist demand of 10%+ across a program area suggests the district could expand capacity, add sections, or increase pricing. Individual programs with high waitlists relative to their size are prime candidates for additional sessions.</p>
          </GuideSection>

          {/* ── Classification Mix — manager only ── */}
          {isManager&&<GuideSection title="Program Mix by Classification" accent="#00A9CE">
            <p className="text-sm text-slate-700 mb-3">Breaks down the inventory by how programs are classified and shows the financial profile of each group.</p>
            <div className="space-y-2">
              {[
                {label:"Community Driven",color:"#5C462B", desc:"Programs offered primarily for public benefit regardless of revenue. These are expected to run at a subsidy. Monitor total subsidy cost relative to district mission priorities."},
                {label:"Revenue Driven",  color:"#84BD00", desc:"Programs expected to generate surplus revenue that can offset community-driven program subsidies. If these are not hitting 100%+ cost recovery, investigate pricing or attendance."},
                {label:"Both",            color:"#ffffff", desc:"Programs with mixed objectives. Review individually — the target depends on the specific program context."},
              ].map(r=>(
                <div key={r.label} className="flex gap-3 p-3 rounded-lg border border-slate-100 bg-slate-50">
                  <div className="w-3 h-3 rounded-full mt-1 shrink-0" style={{backgroundColor:r.color}}/>
                  <div>
                    <div className="text-sm font-bold text-slate-800">{r.label}</div>
                    <div className="text-xs text-slate-700 mt-0.5">{r.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </GuideSection>
          }

          <GuideSection title="NPS (Net Promoter Score)" accent="#00A9CE">
            <p className="text-sm text-slate-700 mb-3">NPS measures how likely participants are to recommend the program. Scores range from 0 to 100. It is entered manually on the program form — it is not calculated automatically.</p>
            <div className="grid grid-cols-3 gap-2 text-xs text-center mb-3">
              <div className="p-2 rounded-lg bg-green-50 border border-green-200"><span className="font-bold text-green-700">70–100</span><div className="text-slate-700 mt-0.5">Strong — promoters far outnumber detractors</div></div>
              <div className="p-2 rounded-lg bg-yellow-50 border border-yellow-200"><span className="font-bold text-yellow-700">50–69</span><div className="text-slate-700 mt-0.5">Acceptable — room to improve</div></div>
              <div className="p-2 rounded-lg bg-red-50 border border-red-200"><span className="font-bold text-red-600">0–49</span><div className="text-slate-700 mt-0.5">Needs Review — participant dissatisfaction likely</div></div>
            </div>
            <p className="text-sm text-slate-700">Programs with low NPS but healthy fill rates are worth investigating — participants may be returning out of convenience rather than satisfaction, and a competitor or format change could quickly erode enrollment.</p>
          </GuideSection>

          {/* ── Needs Attention — manager only ── */}
          {isManager&&<GuideSection title="Needs Attention Queue" accent="#E35205">
            <p className="text-sm text-slate-700 mb-3">An automatically generated action list of programs that meet at least one of the following conditions, sorted by fill rate ascending (worst first):</p>
            <div className="space-y-1.5">
              {[
                {flag:"Status = Needs Redesign", detail:"Fill rate below 60% or cost recovery below 50%"},
                {flag:"Trend = Declining",       detail:"Staff has marked this program as declining over time"},
                {flag:"Fill Rate < 50%",         detail:"Critically low attendance — fewer than half of spots filled"},
              ].map(r=>(
                <div key={r.flag} className="flex gap-2 text-sm">
                  <span className="text-red-500 shrink-0">▸</span>
                  <span><span className="font-semibold text-slate-800">{r.flag}</span> — <span className="text-slate-700">{r.detail}</span></span>
                </div>
              ))}
            </div>
            <p className="text-sm text-slate-700 mt-3">Use this queue as your weekly check-in list. Programs that appear here need a decision: redesign, remarket, adjust pricing, or sunset. The queue is capped at 8 programs — if more qualify, the 8 with the lowest fill rates are shown.</p>
          </GuideSection>
          }

          {/* Capacity Calculator moved to its own tab */}


          {/* Redesign Strategies moved to its own tab */}

        </div>
      )}
      {sec==="philosophy"&&(
        <div className="p-5 space-y-6">
          {!isManager ? (
            /* ─────────────────── STAFF VIEW ─────────────────── */
            <>
              <div className="rounded p-6 text-white" style={{background:"#00A9CE"}}>
                <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"#ffffff"}}>{DISTRICT_CONFIG.shortName} Recreation</div>
                <div className="text-2xl font-black mb-2">Recreation Programming Philosophy</div>
                <div className="text-sm opacity-80">Our goal is to offer great programs while using our resources responsibly. Every program should support at least three of the five pillars below — including both required pillars.</div>
              </div>

              {/* Required badge */}
              <div className="flex items-center gap-2">
                <div className="h-px flex-1 bg-slate-200"/>
                <span className="text-xs font-bold uppercase tracking-widest text-slate-700">Five Pillars</span>
                <div className="h-px flex-1 bg-slate-200"/>
              </div>

              <div className="space-y-3">
                {[
                  {n:"1",label:"Fiscal Sustainability",required:true,color:"#5C462B",icon:"💰",
                    what:"Programs should cover their costs when possible, be priced appropriately, and use staff and resources efficiently.",
                    simple:"Avoid unintentional losses. Some programs may be intentionally subsidized because they serve the community — that's okay when it's a deliberate choice."},
                  {n:"2",label:"Data Driven Decisions",required:true,color:"#5C462B",icon:"📊",
                    what:"Decisions are guided by measurable data: fill rate, enrollment trend, waitlist volume, participant satisfaction, and retention rate.",
                    simple:"Most programs should reach at least 60% enrollment. Programs that struggle multiple seasons should be redesigned or reconsidered."},
                  {n:"3",label:"Community Impact",required:false,color:"#00A9CE",icon:"🤝",
                    what:"Strong programs serve a clear audience, attract participants, and provide meaningful experiences.",
                    simple:"Mission-driven programs remain important even if they require subsidy — as long as the community benefit is clear and intentional."},
                  {n:"4",label:"Space Optimization",required:false,color:"#990066",icon:"🏢",
                    what:"Programs should use prime time space effectively, align staffing with participation, and improve scheduling when possible.",
                    simple:"Use space and staff wisely. A program running at 30% in a peak-demand room is a scheduling opportunity."},
                  {n:"5",label:"Innovation",required:false,color:"#D4850A",icon:"💡",
                    what:"Staff are encouraged to test new ideas. Pilot programs are supported when they address community interests, have clear goals, and stay within budget.",
                    simple:"Try new things responsibly. Pilots need a goal and a plan — not just an idea."},
                ].map(p=>(
                  <div key={p.n} className="rounded border border-slate-100 overflow-hidden shadow-sm">
                    <div className="px-4 py-3 flex items-center gap-3" style={{background:p.color}}>
                      <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-sm font-black shrink-0" style={{color:p.color}}>{p.n}</div>
                      <div className="flex-1">
                        <div className="font-bold text-white text-sm">{p.label}</div>
                      </div>
                      {p.required&&<span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{background:"#00A9CE",color:"#5C462B"}}>REQUIRED</span>}
                      <span className="text-xl">{p.icon}</span>
                    </div>
                    <div className="p-4 space-y-2">
                      <p className="text-sm text-slate-800 font-medium">{p.what}</p>
                      <p className="text-xs text-slate-700 italic">{p.simple}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Bottom summary */}
              <div className="rounded bg-slate-50 border border-slate-100 p-5">
                <div className="font-bold text-slate-800 text-sm mb-3">What we're aiming for</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {["Intentional","Well attended","Financially responsible","Valuable to the community"].map(v=>(
                    <div key={v} className="flex items-center gap-2 text-sm text-slate-700">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{background:"#00A9CE"}}/>
                      {v}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-slate-700 mt-3">The goal is not to eliminate programs. The goal is to ensure every program is intentional and aligned with the District's long-term health.</p>
              </div>
            </>
          ) : (
            /* ─────────────────── MANAGER VIEW ─────────────────── */
            <>
              <div className="rounded p-6 text-white" style={{background:"linear-gradient(135deg,#00A9CE 0%,#990066 100%)"}}>
                <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"#ffffff"}}>Manager Reference</div>
                <div className="text-2xl font-black mb-2">Recreation Programming Philosophy</div>
                <div className="text-sm opacity-80">The framework for evaluating, improving, and managing recreation programs as a unified service offering — not isolated decisions. Programs must align with at least 3 of 5 pillars, including both required pillars.</div>
              </div>

              {/* Purpose */}
              <GuideSection title="Purpose & Financial Goals" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-4">This framework ensures programming decisions are intentional, data-informed, and aligned with the District's long-term financial health. The broader goal is to move overall program margin from 6–7% today toward <span className="font-bold text-slate-800">10–12% over several years</span> — generating meaningful capital capacity internally.</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    {label:"Improve financial sustainability",icon:"📈"},
                    {label:"Reduce unintentional program losses",icon:"🛡"},
                    {label:"Protect long-term capital stability",icon:"🏛"},
                    {label:"Maintain mission-driven programming",icon:"❤️"},
                  ].map(g=>(
                    <div key={g.label} className="rounded-lg bg-slate-50 border border-slate-100 p-3 text-center">
                      <div className="text-2xl mb-1">{g.icon}</div>
                      <div className="text-xs text-slate-700 font-medium">{g.label}</div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* Five Pillars — detailed */}
              <GuideSection title="The Five Pillars — Full Detail" accent="#00A9CE">
                <div className="space-y-4">
                  {[
                    {n:"1",label:"Fiscal Sustainability",required:true,color:"#5C462B",
                      expectations:[
                        "Programs must align with assigned cost recovery bands (see District Standards tab)",
                        "Program surplus or loss must be understood and tracked — not just reported",
                        "Programs below 50% cost recovery require redesign unless intentionally subsidized with documentation",
                        "Pricing and staffing should reflect actual demand",
                      ],
                      note:"Community-driven programs may operate below market recovery levels — but subsidy must be intentional and documented. Unintentional loss should always be corrected."},
                    {n:"2",label:"Data Driven Decisions",required:true,color:"#5C462B",
                      expectations:[
                        "Minimum 60% fill rate to run most programs — below this triggers a review conversation",
                        "Programs with two consecutive weak seasons require a documented redesign plan",
                        "Programs with three weak seasons require a formal sunset review",
                        "Participation trends, feedback, and retention data should inform every renewal decision",
                      ],
                      note:"'Weak season' means below fill rate or cost recovery thresholds. One off-season can happen. Two in a row is a pattern. Three requires a decision."},
                    {n:"3",label:"Community Impact",required:false,color:"#00A9CE",
                      expectations:[
                        "Program must serve a clear, identifiable audience",
                        "Enrollment relative to capacity should be tracked and improving",
                        "Waitlists signal expansion opportunities — document and act on them",
                        "Retention trends indicate whether the program is delivering ongoing value",
                      ],
                      note:"Mission-driven programs can justify subsidy when community benefit is clearly documented. 'We've always offered it' is not sufficient justification."},
                    {n:"4",label:"Space Optimization",required:false,color:"#990066",
                      expectations:[
                        "Prime-time slots should be occupied by high-demand, revenue-appropriate programs",
                        "Participant-to-staff ratios should align with actual enrollment — not budgeted enrollment",
                        "Scheduling reviews should happen at least annually per program area",
                        "Underutilized high-demand spaces represent a direct financial opportunity",
                      ],
                      note:"Scheduling changes can improve both participation and financial sustainability simultaneously — it's not always about pricing or programming."},
                    {n:"5",label:"Innovation",required:false,color:"#D4850A",
                      expectations:[
                        "Pilot programs must have defined goals and a measurement plan before launch",
                        "Pilot spending should remain within approved budget limits",
                        "Success is measured by participation AND financial performance together",
                        "Pilots not meeting targets should be modified or sunset, not carried forward indefinitely",
                      ],
                      note:"Innovation should support both community needs and long-term sustainability. A great idea that loses money without a path to viability is not a sustainable pilot."},
                  ].map(p=>(
                    <div key={p.n} className="rounded border border-slate-100 overflow-hidden">
                      <div className="px-4 py-3 flex items-center gap-3" style={{background:p.color}}>
                        <div className="w-7 h-7 rounded-full bg-white flex items-center justify-center text-xs font-black shrink-0" style={{color:p.color}}>{p.n}</div>
                        <span className="font-bold text-white">{p.label}</span>
                        {p.required&&<span className="ml-auto text-xs font-bold px-2 py-0.5 rounded-full" style={{background:"#00A9CE",color:"#5C462B"}}>REQUIRED</span>}
                      </div>
                      <div className="p-4">
                        <div className="space-y-1.5 mb-3">
                          {p.expectations.map((e,i)=>(
                            <div key={i} className="flex gap-2 text-xs text-slate-700">
                              <span className="shrink-0 mt-0.5 font-bold" style={{color:p.color}}>›</span>
                              {e}
                            </div>
                          ))}
                        </div>
                        <div className="rounded-lg px-3 py-2 text-xs text-slate-700 italic border-l-2" style={{borderColor:p.color,background:"#f8fafc"}}>{p.note}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* Service Offering Management */}
              <GuideSection title="Managing Programs as a Service Offering" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-4">The Recreation Department manages programs as a <span className="font-bold text-slate-800">service offering portfolio</span> — not isolated decisions. Annual targets for the portfolio:</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 mb-4">
                  {[
                    {label:"Improve overall program margin",icon:"📈"},
                    {label:"Improve cost recovery distribution",icon:"⚖️"},
                    {label:"Redesign or retire ~5% of programs annually",icon:"🔄"},
                    {label:"Strengthen capital reserve via net contribution",icon:"🏦"},
                  ].map(g=>(
                    <div key={g.label} className="rounded-lg bg-slate-50 border border-slate-100 p-3">
                      <div className="text-xl mb-1">{g.icon}</div>
                      <div className="text-xs text-slate-700">{g.label}</div>
                    </div>
                  ))}
                </div>
                <div className="rounded-lg  border border-amber-200 px-4 py-3 text-xs text-amber-800">
                  <span className="font-bold">Capital link:</span> Improving program margin from 6–7% to 10–12% over several years directly supports operating reserves, deferred maintenance reduction, facility reinvestment, and capital reserve strengthening. Program discipline is infrastructure investment.
                </div>
              </GuideSection>

              {/* Quarterly Review */}
              <GuideSection title="Quarterly Review Process" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-3">Rec Admin conducts quarterly program reviews focusing on five areas. Use the Program Review tab to log reviews for individual programs.</p>
                <div className="space-y-2">
                  {[
                    {item:"Margin movement",detail:"Which programs improved or declined? Are the right programs growing?"},
                    {item:"Programs below thresholds",detail:"Any new programs crossing into Monitor or Needs Redesign? What's the plan?"},
                    {item:"Redesign plans",detail:"Status check on programs that were flagged last quarter. Are changes being made?"},
                    {item:"Innovation pilots",detail:"How are pilots performing? Continue, modify, or sunset?"},
                    {item:"Service offering balance",detail:"Is the portfolio mix still aligned with the district's mission and financial targets?"},
                  ].map((r,i)=>(
                    <div key={i} className="flex gap-3 p-3 rounded-lg border border-slate-100">
                      <span className="w-5 h-5 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0 mt-0.5" style={{background:"#00A9CE",color:"#5C462B"}}>{i+1}</span>
                      <div>
                        <div className="text-sm font-bold text-slate-800">{r.item}</div>
                        <div className="text-xs text-slate-700">{r.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* Action thresholds quick ref */}
              <GuideSection title="Action Thresholds — Quick Reference" accent="#E35205">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase">
                      <th className="px-4 py-2 text-left font-semibold">Condition</th>
                      <th className="px-4 py-2 text-left font-semibold">Trigger</th>
                      <th className="px-4 py-2 text-left font-semibold">Required Action</th>
                    </tr></thead>
                    <tbody>
                      {[
                        {cond:"Cost recovery below 50%",  trigger:"Any season",            action:"Redesign required OR document intentional subsidy",color:"#FDF0E6"},
                        {cond:"Fill rate below 60%",      trigger:"Any season",            action:"Review conversation with supervisor",              color:"#fef9c3"},
                        {cond:"Two weak seasons",         trigger:"Consecutive",           action:"Documented redesign plan required",               color:"#FEF4DC"},
                        {cond:"Three weak seasons",       trigger:"Consecutive",           action:"Formal sunset review required",                   color:"#FDF0E6"},
                        {cond:"Pilot misses targets",     trigger:"End of pilot season",   action:"Modify or sunset — do not carry forward",         color:"#fef9c3"},
                        {cond:"Prime time underutilized", trigger:"Scheduling review",     action:"Reschedule or replace with higher-demand program", color:"#f1f5f9"},
                      ].map((r,i)=>(
                        <tr key={i} className="border-t border-slate-50" style={{background:r.color}}>
                          <td className="px-4 py-2.5 font-semibold text-slate-800 text-xs">{r.cond}</td>
                          <td className="px-4 py-2.5 text-xs text-slate-700">{r.trigger}</td>
                          <td className="px-4 py-2.5 text-xs text-slate-700 font-medium">{r.action}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </GuideSection>
            </>
          )}
        </div>
      )}

      {sec==="setup"&&(
        <div className="p-5 space-y-6">

          {/* ── Header ── */}
          <div className="rounded p-6 text-white" style={{background:"linear-gradient(135deg,#5C462B 0%,#00A9CE 100%)"}}>
            <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"rgba(255,255,255,0.7)"}}>Program Entry Standards</div>
            <div className="text-2xl font-black mb-2">How to Set Up Programs in the Dashboard</div>
            <p className="text-sm opacity-80">Answers the three most common decisions staff face: umbrella vs. individual records, shared costs like lifeguards, and tracking sub-programs over time.</p>
          </div>

          {/* ── Decision 1: Umbrella vs Individual ── */}
          <div className="rounded border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 text-sm font-bold text-white" style={{background:"#5C462B"}}>Decision 1 — One Record Per Program, or an Umbrella?</div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-700">This is the most important setup decision. The rule is simple: <span className="font-bold text-slate-800">match how your budget is structured in Incode.</span></p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded border-2 border-green-200 overflow-hidden">
                  <div className="px-4 py-2.5 bg-green-50 text-xs font-bold text-green-800 uppercase tracking-wide">✓ Use Separate Records When...</div>
                  <div className="p-4 space-y-2 text-sm text-slate-700">
                    <p>Each program has its own budget line in Incode with separate revenue and cost tracking.</p>
                    <p>Programs have meaningfully different fee structures, audiences, or cost drivers.</p>
                    <p>You need cost recovery visibility at the individual program level.</p>
                    <div className="mt-3 pt-3 border-t border-green-100 text-xs text-green-700 font-semibold">
                      Examples: Swim Lessons vs. Swim Team vs. Lifeguard Training — each has its own fees and costs and should be tracked separately.
                    </div>
                  </div>
                </div>
                <div className="rounded border-2 border-blue-200 overflow-hidden">
                  <div className="px-4 py-2.5 bg-blue-50 text-xs font-bold text-blue-800 uppercase tracking-wide">✓ Use an Umbrella Record When...</div>
                  <div className="p-4 space-y-2 text-sm text-slate-700">
                    <p>Multiple classes share one budget line in Incode (one revenue total, one cost total).</p>
                    <p>The programs are the same category running at different times or skill levels.</p>
                    <p>You don't need or track separate financials per class — just total enrollment by class.</p>
                    <div className="mt-3 pt-3 border-t border-blue-100 text-xs text-blue-800 font-semibold">
                      Examples: Visual Arts (Brushstrokes, Sewing, Fashion Design all in one Incode line). Adult Fitness Classes. Drop-In Gym.
                    </div>
                  </div>
                </div>
              </div>
              <div className="rounded px-4 py-3 text-sm" style={{background:"rgba(0,169,206,0.06)",border:"1px solid rgba(0,169,206,0.2)"}}>
                <span className="font-bold" style={{color:"#00A9CE"}}>Visual Arts example:</span>
                <span className="text-slate-700"> Create one record called <span className="font-semibold">Visual Arts</span> with Season = All Year (since it runs year-round). Enter the combined Incode budget numbers. Then use the <span className="font-semibold">Individual Classes/Sessions tab</span> in Actuals to track Brushstrokes, Sewing, and Fashion Design enrollment separately. This gives you financial accuracy at the budget level AND enrollment visibility at the class level.</span>
              </div>
            </div>
          </div>

          {/* ── Decision 2: Annual vs Seasonal ── */}
          <div className="rounded border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 text-sm font-bold text-white" style={{background:"#5C462B"}}>Decision 2 — Annual Budget vs. Seasonal Entry</div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-700">Some programs run all year (Visual Arts, Fitness Center classes, Clubhouse). Others run in a specific season (Summer Camps, Flag Football). This affects how you enter them.</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="bg-slate-50 text-xs text-slate-500 uppercase tracking-wider">
                    <th className="px-4 py-2 text-left font-semibold">Situation</th>
                    <th className="px-4 py-2 text-left font-semibold">Season to Select</th>
                    <th className="px-4 py-2 text-left font-semibold">How to Track Progress</th>
                  </tr></thead>
                  <tbody>
                    {[
                      {situation:"One Incode budget line for the full year (e.g. Visual Arts)",season:'Select "All Year"',how:"Enter annual budget numbers. Use the Sessions tab in Actuals to track enrollment per class each quarter."},
                      {situation:"Program runs only one season (e.g. Summer Day Camps)",season:"Select the actual season (Summer)",how:"Enter seasonal budget and actuals. Duplicate for next year's season when ready."},
                      {situation:"Same program runs in multiple seasons (e.g. Adult Yoga — Fall and Spring)",season:"Create one record per season",how:"Use Multi-Season tab to see trends across both. Duplicate the record to create next season's entry."},
                      {situation:"Ongoing league (e.g. Adult Volleyball, runs Fall/Winter/Spring)",season:"Create one record per season",how:"Track enrollment per session. Use Multi-Season tab for year-over-year fill rate trends."},
                    ].map((r,i)=>(
                      <tr key={i} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/50"}`}>
                        <td className="px-4 py-3 text-slate-800 font-medium">{r.situation}</td>
                        <td className="px-4 py-3"><span className="text-xs font-bold px-2 py-1 rounded" style={{background:"rgba(0,169,206,0.1)",color:"#00A9CE"}}>{r.season}</span></td>
                        <td className="px-4 py-3 text-slate-700 text-xs">{r.how}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* ── Decision 3: Shared Costs ── */}
          <div className="rounded border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 text-sm font-bold text-white" style={{background:"#00A9CE"}}>Decision 3 — Shared Costs Across Programs</div>
            <div className="p-5 space-y-5">

              <p className="text-sm text-slate-700">Some costs don't belong to one program — they support several at once. A karate instructor who teaches three levels. Lifeguards covering the pool while swim lessons, swim team, and open swim all run. A stage manager for the fall and spring productions. These costs need to land somewhere, and splitting them by enrollment is the most defensible method.</p>

              {/* Real examples grid */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  {icon:"🥋",title:"Karate instructor teaches Beginner, Intermediate, and Advanced",cost:"Instructor contract: $4,800/season",split:"Split by enrollment across all three levels. Beginner (40 kids) gets more than Advanced (12 kids)."},
                  {icon:"🏊",title:"Lifeguards on deck while three pool programs run simultaneously",cost:"3 guards × 10 weeks × 20 hrs × $15 = $9,000",split:"Split across Swim Lessons, Swim Team, and Swim Team Prep by enrollment. Each program owns its share of the deck."},
                  {icon:"🎭",title:"Stage manager supports Fall Children's Theater and Spring Musical",cost:"Stage manager contract: $2,400",split:"Split evenly or by rehearsal hours — each production gets half, or weight it by how many rehearsals each one used."},
                  {icon:"🚐",title:"Van driver transports kids across three summer camp groups",cost:"Driver wages + mileage: $1,200",split:"Split equally across Day Camp, STEM Camp, and Art Camp — same driver, same miles, same three groups."},
                  {icon:"🎨",title:"Supply order covers materials for three art classes running the same session",cost:"Supply order: $600",split:"Split by enrollment. Brushstrokes (18 kids) gets more than Fashion Design (8 kids)."},
                  {icon:"🏋️",title:"Fitness equipment maintenance covers Group X, Yoga Studio, and Spin",cost:"Annual service contract: $1,800",split:"Split equally across three spaces — or by class count if one room runs far more sessions than the others."},
                ].map(ex=>(
                  <div key={ex.title} className="rounded border border-slate-100 p-4 space-y-2">
                    <div className="text-lg">{ex.icon}</div>
                    <div className="text-sm font-bold text-slate-800 leading-snug">{ex.title}</div>
                    <div className="text-xs font-mono text-slate-500">{ex.cost}</div>
                    <div className="text-xs text-slate-700 leading-relaxed"><span className="font-semibold text-slate-800">How to split: </span>{ex.split}</div>
                  </div>
                ))}
              </div>

              {/* The process */}
              <div className="rounded border border-slate-100 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-800 text-white text-xs font-bold uppercase tracking-wide">How to Do It — The 3-Step Process</div>
                {[
                  {n:"1",title:"Know your total",detail:"Add up the full cost for the shared expense. Instructor contract, guard wages, supply order — whatever it is. One number."},
                  {n:"2",title:"Run the Allocation Calculator",detail:"Guide & Resources → 💰 Allocation Calculator. Enter the total, select the programs it covers, pick 'By Enrollment' (or Equal Split if you don't have enrollment yet). The tool calculates each program's share instantly."},
                  {n:"3",title:"Apply it",detail:"Hit Apply — the calculator writes directly to each program's cost fields. Each program now shows its real share of the shared cost. Run it at the start of the season with budgeted enrollment, then again at the end with actuals."},
                ].map(s=>(
                  <div key={s.n} className="flex gap-4 px-4 py-3 border-t border-slate-100">
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-sm font-black shrink-0 mt-0.5" style={{background:"#00A9CE"}}>{s.n}</div>
                    <div>
                      <div className="text-sm font-bold text-slate-800 mb-0.5">{s.title}</div>
                      <div className="text-xs text-slate-700 leading-relaxed">{s.detail}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded px-4 py-3 text-xs" style={{background:"rgba(92,70,43,0.05)",border:"1px solid rgba(92,70,43,0.12)"}}>
                <span className="font-bold text-slate-800">Start of season vs. end of season: </span>
                <span className="text-slate-700">At the start, use Equal Split or budgeted enrollment — just get something in place. At season end, re-run the calculator with actual enrollment and hit Apply again. The actuals fields update and cost recovery reflects reality.</span>
              </div>
            </div>
          </div>

          {/* ── Using the Sessions Tab for Quarterly Tracking ── */}
          <div className="rounded border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 text-sm font-bold text-white" style={{background:"#990066"}}>Tracking Sub-Program Progress with the Sessions Tab</div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-700">For umbrella programs like Visual Arts running all year, the Sessions tab in Actuals is your tool for quarterly and seasonal visibility into individual classes.</p>

              <div className="rounded border border-slate-100 overflow-hidden">
                <div className="px-4 py-2 bg-slate-50 text-xs font-bold text-slate-700 uppercase tracking-wider">How Visual Arts quarterly tracking works</div>
                {[
                  {period:"Start of year",action:"Create one Visual Arts record. Set Season = All Year. Enter full-year Incode budget numbers in Budgeted tab."},
                  {period:"After each quarter",action:"Open Visual Arts → Actuals tab → Individual Classes/Sessions. Add or update a row for each class (Brushstrokes, Sewing, Fashion Design). Enter current enrollment and capacity. The overall fill rate on the dashboard reflects the combined total."},
                  {period:"Mid-year check",action:"Open the Sessions panel to see which classes are filling and which aren't — without needing separate program records. A class at 30% fill is visible here even though the overall program may look healthy at 70%."},
                  {period:"End of year",action:"Update Actual Revenue and Actual Costs with full-year Incode actuals. The Sessions tab still shows your breakdown by class for reference."},
                ].map((r,i)=>(
                  <div key={i} className={`flex gap-4 px-4 py-3 ${i>0?"border-t border-slate-50":""}`}>
                    <div className="text-xs font-bold px-2 py-1 rounded shrink-0 h-fit mt-0.5 whitespace-nowrap" style={{background:"rgba(153,0,102,0.1)",color:"#990066"}}>{r.period}</div>
                    <div className="text-sm text-slate-700">{r.action}</div>
                  </div>
                ))}
              </div>

              <div className="rounded px-4 py-3 text-xs" style={{background:"#FEF4DC",border:"1px solid rgba(246,171,0,0.3)"}}>
                <span className="font-bold text-amber-800">Limitation to know:</span>
                <span className="text-amber-800"> The Sessions tab tracks enrollment and capacity per class, but not revenue or costs per class. If you need cost recovery at the individual class level (e.g. Brushstrokes vs. Sewing), create separate program records instead of using the umbrella approach.</span>
              </div>
            </div>
          </div>

          {/* ── Quick Reference Table ── */}
          <div className="rounded border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 text-xs font-bold uppercase tracking-widest text-white" style={{background:"#5C462B"}}>Quick Reference — Which Approach to Use</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="bg-slate-50 text-xs text-slate-500 uppercase tracking-wider">
                  <th className="px-4 py-2 text-left font-semibold">Program Type</th>
                  <th className="px-4 py-2 text-left font-semibold">Setup</th>
                  <th className="px-4 py-2 text-left font-semibold">Season</th>
                  <th className="px-4 py-2 text-left font-semibold">Sub-program tracking</th>
                </tr></thead>
                <tbody>
                  {[
                    {type:"Visual Arts (Brushstrokes, Sewing, Fashion Design — one Incode line)",setup:"Umbrella record",season:"All Year",sub:"Sessions tab in Actuals"},
                    {type:"Swim Lessons, Swim Team, Swim Team Prep (separate Incode lines)",setup:"Separate records",season:"Each season",sub:"Allocation Calculator for shared lifeguard cost"},
                    {type:"Aquatics (if one Incode line covers all pool programs)",setup:"Umbrella record",season:"All Year or seasonal",sub:"Sessions tab + Allocation Calculator for lifeguard split"},
                    {type:"Adult Yoga — runs Fall and Spring",setup:"One record per season",season:"Fall / Spring",sub:"Multi-Season tab for trend view"},
                    {type:"Flag Football (Fall only)",setup:"One record",season:"Fall",sub:"Sessions tab if multiple divisions"},
                    {type:"Clubhouse / Preschool (11 sites, one Incode line)",setup:"Umbrella or one record per site",season:"All Year",sub:"Clubhouse Allocation Tool for cost split"},
                    {type:"Summer Day Camps (multiple themes, one budget line)",setup:"Umbrella record",season:"Summer",sub:"Sessions tab — one row per camp theme"},
                    {type:"Summer Day Camps (each theme has own Incode line)",setup:"Separate records per camp",season:"Summer",sub:"Each camp tracks its own fill rate"},
                  ].map((r,i)=>(
                    <tr key={i} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"}`}>
                      <td className="px-4 py-2.5 text-slate-800 text-xs font-medium">{r.type}</td>
                      <td className="px-4 py-2.5"><span className="text-xs font-bold px-2 py-0.5 rounded" style={{background:r.setup==="Umbrella record"?"#E6F6FB":"#EEF5E0",color:r.setup==="Umbrella record"?"#007A99":"#4A6B00"}}>{r.setup}</span></td>
                      <td className="px-4 py-2.5 text-xs text-slate-700 font-mono">{r.season}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-700">{r.sub}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}
      {sec==="capacity"&&(
        <div className="p-5 space-y-4">
          <div>
            <p className="text-sm text-slate-700 mb-1">Estimate the right capacity for your program using industry standards from NRPA, ACSM, ACA, and IPRA. Select a program type, enter your space or staffing details, and get a research-backed starting point.</p>
            <p className="text-xs text-slate-500">These are estimates only — always verify against fire code occupancy limits and any applicable licensing requirements (e.g. Illinois DCFS for camps).</p>
          </div>
          <CapacityCalculator/>
        </div>
      )}

      {sec==="redesign"&&(
        <div className="p-5 space-y-4">
          <div>
            <p className="text-sm text-slate-700 mb-1">When a program is flagged for redesign, these strategies are drawn from NRPA, IPRA, ACA, and CAPRA best practices. In the Program Review, you can quickly select which apply — this page gives you the full context behind each one.</p>
              <p className="text-xs text-slate-500">Tip: In the Program Review, when you select Redesign as the decision, a short list of the most relevant ideas will appear as checkboxes based on your program&#39;s type and specific issues.</p>
          </div>
          <div className="space-y-3">
            {[
              {id:"timing",    color:"#00A9CE", label:"Adjust day or time",                        detail:"NRPA research consistently identifies scheduling as the #1 barrier to recreation participation. Even a single-period shift (e.g., Tuesday 6pm → Thursday 5:30pm) can meaningfully change your audience. Consider peak demand windows for your target demographic: working adults fill weeknight classes; parents of young children prefer Saturday mornings; seniors respond well to mid-morning weekday sessions."},
              {id:"capacity",  color:"#00A9CE", label:"Right-size the capacity",                   detail:"Oversized capacity is a silent killer of program health. A class with 20 spots and 9 enrollees shows 45% fill — the same 9 enrollees in a 14-spot class shows 64% and changes the program's status. NRPA programming guidelines recommend setting initial capacity at 75–80% of your realistic maximum, then adjusting upward based on demand signals."},
              {id:"marketing", color:"#00A9CE", label:"Rewrite the description and remarket",      detail:"IPRA best practices for program marketing emphasize outcome-focused descriptions over logistics. 'Build confidence and strength in a welcoming group environment' outperforms 'Mondays 6–7pm, 8 weeks.' Refresh the program name, lead with the benefit, and identify which platform your audience actually uses. Registration spikes of 20–40% are common after a description rewrite alone."},
              {id:"trial",     color:"#00A9CE", label:"Offer a free or discounted trial",          detail:"Reducing the commitment barrier for first-time participants is a proven tactic. NRPA's Programming Guide cites trial offerings as a top driver of new participant acquisition, particularly for programs where participants are unfamiliar with the format. One complimentary session, a reduced first-week fee, or a bring-a-friend discount all accomplish the same goal."},
              {id:"audience",  color:"#00A9CE", label:"Re-examine the target audience",            detail:"Programs marketed broadly often underperform programs targeted narrowly. Evaluate whether your current participants match your intended audience — if not, either adjust marketing to reach the intended group or adjust the program to serve who is actually showing up. Both are legitimate strategies; the mistake is doing neither."},
              {id:"day_of_week",color:"#00A9CE",label:"Test a different day of the week",          detail:"Day-of-week effects are often underestimated. NRPA survey data shows Thursday and Saturday are consistently the highest-enrollment days for community recreation across most program types. If a Tuesday program is underperforming, a direct comparison test (same program, different day) is low-cost and high-value before making structural changes."},
              {id:"fee_assistance",color:"#00A9CE",label:"Add a fee assistance or scholarship tier",detail:"Programs with lower cost recovery sometimes have a demand problem driven by affordability, not interest. Adding a scholarship tier funded by general revenue or a foundation can reveal latent demand. NRPA equity frameworks and CAPRA standard 8.4 both support tiered pricing as a community service strategy."},
              {id:"location",  color:"#00A9CE", label:"Move the program to a different facility",  detail:"Facility location affects enrollment more than most coordinators expect. Proximity to target demographic, parking, ADA accessibility, and co-location with other programs all influence registration. A program that fails at one facility sometimes fills at another — try before sunsetting."},
              {id:"pricing",   color:"#F6AB00", label:"Review the fee structure",                  detail:"NRPA cost recovery frameworks suggest fees for revenue-driven programs should cover 75–100% of total program cost. If fill rate is healthy but cost recovery is low, the fee is likely underpriced relative to true cost. A fee increase of $5–10 per participant often has minimal impact on enrollment but can move cost recovery significantly."},
              {id:"costs",     color:"#F6AB00", label:"Reduce direct costs",                       detail:"A 10% reduction in direct costs has the same cost recovery impact as a 10% fee increase without the enrollment risk. Review each cost line: Can instructor pay be adjusted? Are commodities being over-ordered? Can the program share supplies with another? Can facility hours be reduced without impacting the program?"},
              {id:"subsidize", color:"#F6AB00", label:"Formally reclassify as Community Driven",   detail:"CAPRA standard 8.1 recognizes intentional subsidization as a legitimate organizational decision when community need is documented. The distinction is between accidental subsidy and intentional subsidy. Reclassifying formally documents the intent and aligns expectations."},
              {id:"bundle",    color:"#F6AB00", label:"Bundle or add a fee tier",                  detail:"A premium tier — reserved spot guarantee, early enrollment access, materials included — allows revenue-generating price differentiation without raising the base fee. Common in NRPA peer agencies. Participants who value convenience will pay a 15–25% premium for certainty of enrollment."},
              {id:"format",    color:"#F6AB00", label:"Change the delivery format",                detail:"Contractual delivery models, hybrid formats, and self-directed open studio formats all reduce per-session overhead. A 60-minute instructed class can often become a 90-minute drop-in studio with an instructor present for the first 30 minutes — same cost, more perceived value."},
              {id:"multi_session",color:"#F6AB00",label:"Convert from multi-session to drop-in",   detail:"Multi-session commitment is a barrier for busy adults. NRPA research shows drop-in and punch-card formats can increase adult participation by 25–35% compared to required multi-session registration. Works well for fitness, open studio, and skills-based programs."},
              {id:"collab_prog",color:"#F6AB00",label:"Combine two underperforming programs",      detail:"Two programs each filling at 45% may together fill a single session at 80%+. IPRA cooperative programming data supports merging complementary programs when individual sections are too small to be sustainable."},
              {id:"instructor",color:"#F6AB00", label:"Evaluate instructor quality and fit",       detail:"Instructor personality and teaching style are among the strongest predictors of repeat enrollment. If cost recovery or enrollment has declined since an instructor change, that correlation is worth investigating. Participant retention drops 40–60% when instructor quality is perceived as inconsistent."},
              {id:"rebranding",color:"#F6AB00", label:"Rename and rebrand the program",            detail:"Program names carry reputations — sometimes unfairly. If a program has declined despite format improvements, a full rebrand (new name, description, positioning) can reset participant perception. IPRA has documented enrollment increases of 30%+ from rebranding alone."},
              {id:"waitlist",  color:"#84BD00", label:"Convert waitlist into a second section",    detail:"A sustained waitlist is demand you are not capturing. If a program has had a waitlist for two or more consecutive seasons, open a second section before redesigning. NRPA recommends treating a waitlist exceeding 15% of capacity as a trigger to evaluate expansion."},
              {id:"pilot",     color:"#E35205", label:"Run a one-season pilot with reduced scope", detail:"Before sunsetting, a minimum viable version tests whether demand exists without full investment. Cut capacity in half, reduce sessions by 30%, reduce supply budget. If the pilot meets threshold targets, it proves a path forward."},
              {id:"partner",   color:"#E35205", label:"Partner with another agency or organization",detail:"IPRA cooperative programming framework documents shared instructors, co-marketed programs, facility-sharing, and joint registrations. Co-programming can simultaneously reduce cost and expand audience."},
              {id:"sunset_review",color:"#E35205",label:"Set a sunset threshold and timeline",    detail:"NRPA program lifecycle guidance recommends defining the specific conditions a program must meet to continue. A documented sunset condition protects both the program and the staff managing it from ambiguity."},
              {id:"feedback_loop",color:"#E35205",label:"Survey current and past participants",    detail:"Before making structural changes, ask the people who enrolled — and those who dropped out. A 3-question exit survey provides more actionable redesign data than any benchmark. CAPRA standard 9.2 requires participant feedback mechanisms."},
              {id:"age_range", color:"#E35205", label:"Narrow or broaden the target age range",   detail:"Age range mismatches create programming difficulty. A youth program spanning ages 6–12 serves six developmental stages poorly; splitting into 6–8 and 9–12 sections typically improves both satisfaction and enrollment."},
              {id:"online_hybrid",color:"#E35205",label:"Add an online or hybrid component",      detail:"Post-2020 NRPA data shows hybrid programming increases participation in instructional programs by 15–25% by removing transportation and scheduling barriers. Works well for educational, discussion-based, and some fitness formats."},
              {id:"camp_curriculum",color:"#84BD00",label:"Add a specialty curriculum track (camps)",detail:"ACA and NRPA data show specialty camps (STEM, arts, sports-specific, nature/outdoor) outperform general day camps in enrollment growth and cost recovery. Specialty tracks can be layered onto an existing general camp as an optional add-on."},
              {id:"league_format",color:"#84BD00",label:"Shift to recreational format (leagues)",  detail:"IPRA participation data shows recreational leagues attract 30–40% more first-time participants than competitive leagues at the community park district level. A recreational division or combined structure can expand the participant base."},
            ].map(s=>(
              <div key={s.id} className="rounded border border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 flex items-center gap-2" style={{borderLeft:"3px solid "+s.color,background:"rgba(0,0,0,0.02)"}}>
                  <div className="text-sm font-bold text-slate-700 flex-1">{s.label}</div>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{background:s.color+"22",color:s.color}}>
                    {s.color==="#00A9CE"?"Demand / Reach":s.color==="#F6AB00"?"Cost / Pricing":s.color==="#E35205"?"Major Change":"Program-Specific"}
                  </span>
                </div>
                <div className="px-4 py-3 text-xs text-slate-600 leading-relaxed">{s.detail}</div>
              </div>
            ))}
          </div>
        </div>
      )}

            {sec==="allocation"&&(
        <AllocationCalculator programs={programs} staffName={staffName} isManager={isManager} db={db} onApplied={onConfigChanged}/>
      )}
      {sec==="clubhouse"&&(
        <ClubhouseAllocationTool db={db} programs={programs} staffName={staffName} onApplied={onConfigChanged}/>
      )}
      {sec==="feereport"&&(
        <FeeReportTab programs={programs} onOpenProgram={onOpenProgram} staffName={staffName}/>
      )}
      {sec==="growth"&&isManager&&(
        <GrowthGoalsTab programs={programs} onOpenProgram={onOpenProgram}/>
      )}
      {sec==="access"&&isManager&&(
        <StaffPinAdmin db={db} staffName={staffName} programs={programs}/>
      )}
      {sec==="fyconfig"&&isManager&&(
        <FYConfigPanel db={db} isManager={isManager} programs={programs} staffName={staffName} onChanged={onConfigChanged}/>
      )}

      {sec==="training"&&(
        <div className="p-5 space-y-6">
          {!isManager ? (
            <>
              {/* ── STAFF HEADER ── */}
              <div className="rounded p-6 text-white" style={{background:"#00A9CE"}}>
                <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"#ffffff"}}>Staff Training Guide</div>
                <div className="text-2xl font-black mb-2">Using the {DISTRICT_CONFIG.shortName} Recreation App</div>
                <div className="text-sm opacity-80 mb-4">This guide walks you through everything in the app — what each number means, how to enter your programs, and how to keep your data current. Read it once and refer back as needed.</div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  {[{n:"1",l:"Log in & set up"},{n:"2",l:"Add your programs"},{n:"3",l:"Update as they run"}].map(s=>(
                    <div key={s.n} className="rounded-lg p-2" style={{background:"rgba(255,255,255,0.1)"}}>
                      <div className="text-lg font-black" style={{color:"#ffffff"}}>{s.n}</div>
                      <div className="opacity-80">{s.l}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* ── GETTING STARTED ── */}
              <GuideSection title="Step 1 — Getting Started" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-4">The app runs in your browser — nothing to download or install. Your manager will share a link. Open it on any computer or phone.</p>
                <div className="rounded-lg border border-slate-200 overflow-hidden mb-4">
                  <div className="px-4 py-2 bg-slate-800 text-white text-xs font-bold uppercase tracking-widest">First Time Setup</div>
                  <div className="p-4 space-y-3">
                    {[
                      {n:"1",text:"Open the app link in your browser"},
                      {n:"2",text:'Type your first and last name (e.g. "Jane Smith") and click Enter — always use both names'},
                      {n:"3",text:"Your name is saved automatically — you won't need to type it again on this device"},
                    ].map(s=>(
                      <div key={s.n} className="flex gap-3 items-start">
                        <div className="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0" style={{background:"#00A9CE"}}>{s.n}</div>
                        <div className="text-sm text-slate-700 pt-0.5">{s.text}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg  border border-amber-200 px-4 py-3 text-xs text-amber-800">
                  <span className="font-bold">Important — always use your first and last name.</span> "Jane" and "Jane Smith" are treated as two different people. If your name isn't consistent across all your programs, they won't appear together when someone filters by staff name. Use the same spelling every time.
                </div>
              </GuideSection>

              {/* ── TABS OVERVIEW ── */}
              <GuideSection title="What Each Tab Does" accent="#00A9CE">
                <div className="space-y-3">
                  {[
                    {icon:"📊",label:"Dashboard",color:"#5C462B",desc:"Your home screen. Shows all your programs as a list with performance numbers. This is where you'll spend most of your time — checking fill rates, updating status, and spotting anything that needs attention."},
                    {icon:"📁",label:"Programs",color:"#00A9CE",desc:"Where you add new programs and edit existing ones. Think of this as your filing cabinet — every program you run gets an entry here with its enrollment, costs, and revenue."},
                    {icon:"📅",label:"Multi-Season",color:"#990066",desc:"A side-by-side view of the same program across multiple seasons. Useful when your manager asks how Fall Dance has trended over the past few years."},
                    {icon:"📚",label:"Guide & Resources",color:"#ffffff",desc:"District standards, formulas, training guide, Capacity Calculator (set program capacity using NRPA/ACSM standards), and Redesign Ideas (27 research-backed strategies when a program needs a change). Start here whenever you have a question."},
                  ].map(t=>(
                    <div key={t.label} className="flex gap-3 p-4 rounded-lg border border-slate-100 bg-slate-50">
                      <div className="text-2xl shrink-0">{t.icon}</div>
                      <div>
                        <div className="text-sm font-bold mb-0.5" style={{color:t.color}}>{t.label}</div>
                        <div className="text-xs text-slate-700">{t.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* ── ADDING A PROGRAM ── */}
              <GuideSection title="Step 2 — How to Add a Program" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-4">Every program you run — classes, camps, events, leagues — should have its own entry. Click <span className="font-bold font-semibold">+ Add Program</span> on the Dashboard or Programs tab to get started.</p>

                <div className="space-y-3">
                  {/* Section 1 - Basic Info */}
                  <div className="rounded-lg border border-slate-100 overflow-hidden">
                    <div className="px-4 py-2.5 flex items-center gap-2" style={{background:"#00A9CE"}}>
                      <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-xs font-black shrink-0" style={{color:"#5C462B"}}>1</span>
                      <span className="text-sm font-bold text-white">Basic Info</span>
                    </div>
                    <div className="p-4 space-y-3">
                      {[
                        {field:"Program Name",tip:"Be specific. \"Adult Watercolor – Fall 2025\" is better than just \"Watercolor.\" This helps you find it later and makes year-over-year comparisons clear."},
                        {field:"Area",tip:"Pick the closest match from the dropdown (Aquatics, Camps, Dance, etc.). This groups your programs with similar ones in department reports."},
                        {field:"Season & Year",tip:"The season when this program runs — Spring, Summer, Fall, or Winter. Use the year it starts. Summer 2026 = June 2026 start."},
                        {field:"Staff Name",tip:"Your name, typed exactly as you entered it when you logged in. If you manage this program with someone else, enter the primary responsible person."},
                        {field:"Classification",tip:"Community Driven = offered for public benefit even at a subsidy (e.g. community events, adaptive programs). Revenue Driven = expected to cover costs (e.g. fitness classes, swimming lessons). Not sure? Ask your manager."},
                      ].map(r=>(
                        <div key={r.field} className="text-sm">
                          <div className="font-semibold text-slate-800 mb-0.5">{r.field}</div>
                          <div className="text-xs text-slate-700">{r.tip}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Section 2 - Enrollment */}
                  <div className="rounded-lg border border-slate-100 overflow-hidden">
                    <div className="px-4 py-2.5 flex items-center gap-2" style={{background:"#00A9CE"}}>
                      <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-xs font-black shrink-0" style={{color:"#00A9CE"}}>2</span>
                      <span className="text-sm font-bold text-white">Enrollment Numbers</span>
                    </div>
                    <div className="p-4 space-y-3">
                      <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2 text-xs text-blue-800 mb-3">
                        <span className="font-bold">Budgeted = your plan before the program runs. Actual = what really happened.</span> You'll fill in Budgeted first, then come back and update Actual after registration closes.
                      </div>
                      {[
                        {field:"Budgeted Enrollment",tip:"Your registration target. How many participants are you hoping to get? This is your goal before the program starts."},
                        {field:"Actual Enrollment",tip:"How many actually registered. Update this once registration closes or the program ends. Leave blank until you know — don't guess."},
                        {field:"Capacity",tip:"The maximum number your space or instructor can handle. If a room holds 20, capacity is 20. Always fill this in — the app needs it to calculate your fill rate."},
                        {field:"Waitlist",tip:"Anyone who wanted to register but couldn't because the program was full. Enter this separately. It signals that you could run another section."},
                      ].map(r=>(
                        <div key={r.field} className="text-sm">
                          <div className="font-semibold text-slate-800 mb-0.5">{r.field}</div>
                          <div className="text-xs text-slate-700">{r.tip}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Section 3 - Revenue */}
                  <div className="rounded-lg border border-slate-100 overflow-hidden">
                    <div className="px-4 py-2.5 flex items-center gap-2" style={{background:"#00A9CE"}}>
                      <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-xs font-black shrink-0" style={{color:"#ffffff"}}>3</span>
                      <span className="text-sm font-bold text-white">Revenue</span>
                    </div>
                    <div className="p-4 space-y-3">
                      {[
                        {field:"Budgeted Revenue",tip:"Budgeted revenue before the program runs. A quick estimate: your fee × budgeted enrollment is a good starting point. (Example: $85/person × 20 people = $1,700)"},
                        {field:"Actual Revenue",tip:"What was actually collected after the program. This might differ from budgeted if enrollment was higher or lower than expected, or if scholarships/discounts were applied."},
                      ].map(r=>(
                        <div key={r.field} className="text-sm">
                          <div className="font-semibold text-slate-800 mb-0.5">{r.field}</div>
                          <div className="text-xs text-slate-700">{r.tip}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Section 4 - Costs */}
                  <div className="rounded-lg border border-slate-100 overflow-hidden">
                    <div className="px-4 py-2.5 flex items-center gap-2" style={{background:"#64748b"}}>
                      <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-xs font-black shrink-0" style={{color:"#64748b"}}>4</span>
                      <span className="text-sm font-bold text-white">Costs — What Goes Where</span>
                    </div>
                    <div className="p-4 space-y-3">
                      <p className="text-xs text-slate-700 mb-2">You enter direct costs. The app automatically adds overhead (10%) and facility cost ($3/hr). You don't need to calculate those yourself.</p>
                      {[
                        {field:"Personnel",tip:"Wages paid to part-time instructors, lifeguards, counselors, or any hourly staff. Do not include your own salary here — that's handled by Program Type."},
                        {field:"Commodities",tip:"Supplies, materials, equipment, uniforms, printing — anything physical you buy for the program."},
                        {field:"Contractuals",tip:"Payments to outside vendors or contractors. For example, a hired performer, a DJ, a licensed curriculum provider."},
                        {field:"Custom Cost Lines",tip:"Two extra lines you can label yourself. Use these for anything that doesn't fit above — for example, transportation, food, permits."},
                        {field:"Facility Hours",tip:"How many hours of district space did this program use? The app charges $3/hour automatically. A 10-week class meeting 2 hrs/week = 20 facility hours."},
                        {field:"Program Type — Very Important",tip:"This tells the app how much of your full-time staff salary to allocate to this program. If you leave it blank, your staff cost shows as $0 — which makes the program look cheaper than it really is. Use Core Program for regular offerings, Special Event for one-time events."},
                      ].map(r=>(
                        <div key={r.field} className="text-sm">
                          <div className="font-semibold text-slate-800 mb-0.5">{r.field}</div>
                          <div className="text-xs text-slate-700">{r.tip}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </GuideSection>

              {/* ── UNDERSTANDING METRICS ── */}
              <GuideSection title="Step 3 — Understanding Your Numbers" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-1">Once your program is saved, the app calculates several performance numbers automatically. Here's exactly what each one means and why it matters.</p>
                <p className="text-xs text-slate-700 mb-4">You'll see these on your Dashboard and in the Programs list.</p>

                {/* Fill Rate */}
                <div className="rounded border border-slate-200 overflow-hidden mb-4">
                  <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                    <div className="text-sm font-bold font-semibold">Fill Rate</div>
                    <div className="font-mono text-xs bg-slate-800 text-slate-100 rounded px-2 py-1 mt-1 inline-block">Actual Enrollment ÷ Capacity</div>
                  </div>
                  <div className="p-4 space-y-2 text-xs text-slate-700">
                    <p>Fill rate tells you how full your program was compared to how many spots were available. If you had 25 spots and 18 people registered, your fill rate is 72%.</p>
                    <p className="font-semibold text-slate-800">What the targets mean:</p>
                    <div className="space-y-1">
                      <div className="flex gap-2 items-center"><span className="w-2 h-2 rounded-full bg-green-500 shrink-0"/><span><span className="font-semibold text-green-700">70% or above = Healthy.</span> Strong demand. No action needed.</span></div>
                      <div className="flex gap-2 items-center"><span className="w-2 h-2 rounded-full bg-yellow-400 shrink-0"/><span><span className="font-semibold text-yellow-700">60–69% = Monitor.</span> Getting close to the threshold. Keep an eye on registration trends.</span></div>
                      <div className="flex gap-2 items-center"><span className="w-2 h-2 rounded-full bg-red-500 shrink-0"/><span><span className="font-semibold text-red-600">Below 60% = Needs Redesign.</span> Low demand. Expect a conversation with your manager about whether to adjust timing, format, or marketing.</span></div>
                    </div>
                    <div className="rounded-lg  border border-amber-100 px-3 py-2 text-amber-800 mt-2">
                      <span className="font-bold">Common issue:</span> If your fill rate shows 0%, it usually means you forgot to enter Capacity. Go back and edit the program.
                    </div>
                  </div>
                </div>

                {/* Cost Recovery */}
                <div className="rounded border border-slate-200 overflow-hidden mb-4">
                  <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                    <div className="text-sm font-bold font-semibold">Cost Recovery</div>
                    <div className="font-mono text-xs bg-slate-800 text-slate-100 rounded px-2 py-1 mt-1 inline-block">Actual Revenue ÷ Total Program Cost</div>
                  </div>
                  <div className="p-4 space-y-2 text-xs text-slate-700">
                    <p>Cost recovery tells you what percentage of the program's cost was covered by what participants paid. 100% means break-even — fees covered every dollar of cost. Below 100% means the district subsidized the rest.</p>
                    <p><span className="font-semibold text-slate-800">Example:</span> Your program cost $1,500 to run and brought in $1,200 in fees. Cost recovery = 80%. The district covered the remaining $300.</p>
                    <p className="font-semibold text-slate-800">Important context:</p>
                    <p>Not every program is expected to reach 100%. Community Driven programs (adaptive rec, community events, free events) may have a target of 0–20% by design — the district intentionally subsidizes them because they serve the community. Check the District Standards tab for your specific program category's target.</p>
                    <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2 text-blue-800 mt-2">
                      <span className="font-bold">Low cost recovery does not mean your program was bad.</span> It depends entirely on what type of program it is. A swim lesson class should cover its costs. A free family event is not expected to.
                    </div>
                  </div>
                </div>

                {/* Net P/L */}
                <div className="rounded border border-slate-200 overflow-hidden mb-4">
                  <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                    <div className="text-sm font-bold font-semibold">Net Profit / (Loss)</div>
                    <div className="font-mono text-xs bg-slate-800 text-slate-100 rounded px-2 py-1 mt-1 inline-block">Actual Revenue − Total Program Cost</div>
                  </div>
                  <div className="p-4 space-y-2 text-xs text-slate-700">
                    <p>The dollar amount left over (or the dollar amount the district covered). A positive number means the program generated more in fees than it cost to run. A negative number means the district made up the difference.</p>
                    <p><span className="font-semibold text-slate-800">Example:</span> Revenue $1,200, total cost $1,500 → Net ($300). The district subsidized this program by $300.</p>
                    <p>Use this to understand financial impact, not to judge whether a program should continue. A ($2,000) loss on a community skating event serving 400 residents is a very different story than a ($2,000) loss on a small fitness class with 3 participants.</p>
                  </div>
                </div>

                {/* Total Program Cost */}
                <div className="rounded border border-slate-200 overflow-hidden mb-4">
                  <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                    <div className="text-sm font-bold font-semibold">Total Program Cost — How It's Built</div>
                  </div>
                  <div className="p-4 space-y-2 text-xs text-slate-700">
                    <p>The total cost shown in the app is <span className="font-semibold">not just what you entered</span>. Four layers are stacked together:</p>
                    <div className="space-y-2 mt-2">
                      {[
                        {n:"1",label:"Your Direct Costs",text:"Personnel + Commodities + Contractuals + custom cost lines. These are numbers you entered."},
                        {n:"2",label:"Admin Overhead (10%)",text:"Added automatically. Covers district-level administrative support. You don't enter this."},
                        {n:"3",label:"FT Staff Cost",text:"$97,700 × your Program Type percentage. This is your salary allocated to the program based on how complex it is to manage."},
                        {n:"4",label:"Facility Cost",text:"$3/hour × the facility hours you entered. Covers the cost of using district space."},
                      ].map(r=>(
                        <div key={r.n} className="flex gap-3 p-3 rounded-lg bg-slate-50 border border-slate-100">
                          <div className="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0" style={{background:"#00A9CE"}}>{r.n}</div>
                          <div><span className="font-semibold text-slate-800">{r.label} — </span><span className="text-slate-700">{r.text}</span></div>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-lg  border border-amber-200 px-3 py-2 text-amber-800 mt-2">
                      <span className="font-bold">This is why Program Type matters so much.</span> If you don't select a Program Type, layer 3 becomes $0 — which makes the program look much cheaper than it really is, and inflates the cost recovery percentage artificially.
                    </div>
                  </div>
                </div>

                {/* Program Status */}
                <div className="rounded border border-slate-200 overflow-hidden mb-4">
                  <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                    <div className="text-sm font-bold font-semibold">Program Status — the Badge</div>
                  </div>
                  <div className="p-4 space-y-2 text-xs text-slate-700">
                    <p>The colored badge next to each program is calculated automatically from fill rate and cost recovery combined. You cannot manually set it.</p>
                    <div className="space-y-2 mt-2">
                      {[
                        {s:"Healthy",color:"#84BD00",rule:"Fill rate ≥ 70% AND cost recovery ≥ 100%",detail:"Program is well-attended and financially sound. No action needed."},
                        {s:"Monitor",color:"#F6AB00",rule:"Fill rate between 60–69%",detail:"One metric is borderline. Keep an eye on it — no action required yet but trends matter."},
                        {s:"Needs Redesign",color:"#E35205",rule:"Fill rate below 60% OR cost recovery below 50%",detail:"Significantly underperforming on at least one dimension. Your manager will likely follow up."},
                      ].map(r=>(
                        <div key={r.s} className="flex gap-3 p-3 rounded-lg border border-slate-100">
                          <span className="px-2 py-0.5 rounded text-xs font-bold text-white h-fit mt-0.5 shrink-0" style={{backgroundColor:r.color}}>{r.s}</span>
                          <div><div className="font-semibold text-slate-700 mb-0.5">{r.rule}</div><div className="text-slate-700">{r.detail}</div></div>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2 text-blue-800 mt-2">
                      <span className="font-bold">Status uses Actual numbers when available.</span> If you haven't entered Actual Enrollment or Actual Revenue yet, it falls back to Budgeted numbers — so it may not reflect what really happened until you update those fields.
                    </div>
                  </div>
                </div>

                {/* Trend */}
                <div className="rounded border border-slate-200 overflow-hidden mb-4">
                  <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                    <div className="text-sm font-bold font-semibold">Trend</div>
                  </div>
                  <div className="p-4 space-y-2 text-xs text-slate-700">
                    <p>Trend shows whether enrollment is growing, stable, or declining compared to the same season last year. You set this manually on the program form — it's not calculated automatically.</p>
                    <div className="space-y-1.5">
                      {[
                        {t:"Growing",c:"#84BD00",d:"Enrollment is up vs. the same season last year"},
                        {t:"Stable",c:"#64748b",d:"Enrollment is roughly the same year over year"},
                        {t:"Declining",c:"#E35205",d:"Enrollment is down vs. last year — flags for manager attention"},
                        {t:"New",c:"#990066",d:"First time offering — no prior year to compare"},
                      ].map(r=>(
                        <div key={r.t} className="flex gap-2 items-center"><span className="font-bold text-xs w-16 shrink-0" style={{color:r.c}}>{r.t}</span><span className="text-slate-700">{r.d}</span></div>
                      ))}
                    </div>
                    <p className="text-slate-700 mt-2">If you're unsure, use Stable. Your manager may update this during review.</p>
                  </div>
                </div>

                {/* NPS */}
                <div className="rounded border border-slate-200 overflow-hidden mb-4">
                  <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                    <div className="text-sm font-bold font-semibold">NPS — Net Promoter Score</div>
                  </div>
                  <div className="p-4 space-y-2 text-xs text-slate-700">
                    <p>NPS is a standard customer satisfaction measure ranging from 0 to 100. It comes from a survey question: <span className="italic">"How likely are you to recommend this program to a friend?"</span> You enter it manually if you collected it.</p>
                    <div className="grid grid-cols-3 gap-2 text-center mt-2">
                      <div className="p-2 rounded-lg bg-green-50 border border-green-100"><div className="font-bold text-green-700">70–100</div><div className="text-slate-700 mt-0.5">Strong — participants are enthusiastic</div></div>
                      <div className="p-2 rounded-lg bg-yellow-50 border border-yellow-100"><div className="font-bold text-yellow-700">50–69</div><div className="text-slate-700 mt-0.5">Acceptable — room to improve</div></div>
                      <div className="p-2 rounded-lg bg-red-50 border border-red-100"><div className="font-bold text-red-600">0–49</div><div className="text-slate-700 mt-0.5">Needs review — some dissatisfaction</div></div>
                    </div>
                    <p className="text-slate-700 mt-2">NPS is optional. If you didn't collect it, leave the field blank. It won't affect fill rate or cost recovery calculations.</p>
                  </div>
                </div>
              </GuideSection>

              {/* ── WHEN TO UPDATE ── */}
              <GuideSection title="Step 4 — When to Update Your Data" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-4">The dashboard is only useful if the data is current. Here's what to do and when.</p>
                <div className="space-y-2">
                  {[
                    {when:"Before registration opens",icon:"📋",color:"#5C462B",what:"Create the program entry. Fill in: Program Name, Area, Season/Year, Staff Name, Classification, Program Type, Capacity, Budgeted Enrollment, Budgeted Revenue, and all known direct costs. This gives your manager a planning view."},
                    {when:"When registration closes",icon:"✅",color:"#00A9CE",what:"Update Actual Enrollment with the final count. Add any Waitlist numbers. Revenue doesn't need to be final yet if collection isn't complete."},
                    {when:"When the program ends",icon:"💰",color:"#ffffff",what:"Update Actual Revenue with what was collected. Confirm costs are accurate. Set the Trend field (Growing/Stable/Declining). Add any Notes that explain unusual results — a canceled week, a weather cancellation, an unusually large group."},
                    {when:"If you collected participant feedback",icon:"⭐",color:"#990066",what:"Add your NPS score. Optional but valuable for long-term program tracking."},
                    {when:"Anytime something changes",icon:"✏️",color:"#64748b",what:"Click the program name from the Dashboard or Programs tab and edit it. Every change saves immediately and metrics recalculate right away."},
                  ].map((r,i)=>(
                    <div key={i} className="flex gap-3 p-4 rounded-lg border border-slate-100">
                      <div className="text-xl shrink-0">{r.icon}</div>
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wide mb-1" style={{color:r.color}}>{r.when}</div>
                        <div className="text-sm text-slate-700">{r.what}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* ── EXPORTING ── */}
              <GuideSection title="Exporting and Reports" accent="#64748b">
                <div className="space-y-3">
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-sm font-bold text-slate-800 mb-1">↓ Export CSV</div>
                    <div className="text-xs text-slate-700 mb-2">Downloads a spreadsheet of all visible programs with all metrics calculated. Opens in Excel or Google Sheets.</div>
                    <div className="text-xs text-slate-700">Tip: filter to your name first, then export — so you only get your own programs.</div>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-sm font-bold text-slate-800 mb-1">⬜ Season Report (PDF)</div>
                    <div className="text-xs text-slate-700 mb-2">Generates a printable summary of your filtered programs. Opens your browser's print dialog — choose "Save as PDF."</div>
                    <div className="text-xs text-slate-700">Tip: set your filters first (your name, a specific season) before clicking — the report shows exactly what's on screen.</div>
                  </div>
                </div>
              </GuideSection>

              {/* ── FAQ ── */}
              <GuideSection title="Common Questions" accent="#990066">
                <div className="space-y-3">
                  {[
                    {q:"My program shows 'Needs Redesign' but it actually went really well. What's wrong?",a:"Status is calculated from your actual numbers. If Actual Enrollment or Actual Revenue hasn't been updated since the program ran, the app is still using your budgeted figures — which may have been conservative. Go edit the program and enter the real numbers. Status will update immediately."},
                    {q:"My fill rate shows 0% but the program ran fine.",a:"This almost always means Capacity was left blank or set to 0. Without a capacity number, the app can't calculate how full you were. Go back and add it."},
                    {q:"I don't know what Program Type to pick.",a:"Start here: is it a regular ongoing class or activity? Pick Core Program. Is it a one-time event? Pick Special Event. Is it a series of classes? Pick Small Program or Large Program depending on how complex it is. Your manager can help you pick if you're unsure — it's better to ask than leave it blank."},
                    {q:"My cost recovery is very low. Am I doing something wrong?",a:"Not necessarily. Cost recovery targets vary by program type. A community benefit program (adaptive rec, a free event, a subsidized youth program) may have a 0–20% target by design. Check the District Standards tab under your program's category. If your target is low, a low cost recovery is expected and appropriate."},
                    {q:"Should I enter every program, even small or one-time ones?",a:"Yes. The dashboard averages and comparisons are only accurate when all programs are entered. A partial list skews the metrics and makes the portfolio look healthier or sicker than it really is."},
                    {q:"A program was canceled midway. How do I enter it?",a:"Enter it as you planned, then update Actual Enrollment and Actual Revenue to reflect what happened before the cancellation. Add a note explaining it was canceled (e.g. 'Canceled after week 4 — low enrollment'). This keeps the record honest and gives context for future planning."},
                    {q:"I made a mistake. Can I change data after saving?",a:"Yes, anytime. Click the program name on the Dashboard or Programs tab, edit any field, and save. All metrics recalculate immediately. There's no lock-out period."},
                    {q:"What's the difference between Budgeted and Actual fields?",a:"Budgeted = your plan before the program runs (enrollment target, budgeted revenue). Actual = what really happened (real enrollment count, real revenue collected). You fill in Budgeted first, then come back and update Actual after the program ends."},
                  {q:"What if I run a year-round program — do I enter it every season?",a:"No. Select All Year as the season and enter it once per year. Do your budgeted entry at the start of the year and your actuals entry at year-end."},
                  {q:"Can I enter 0 on the waitlist?",a:"Yes — entering 0 means you confirmed there is no waitlist. Leaving the field blank means you did not check. These mean different things to the dashboard, so enter 0 if you know it is empty."},
                  {q:"How do I figure out what capacity to set for my program?",a:"Check the Capacity Calculator tab in Guide & Resources. Select your program type, enter your room size or staff count, and it gives you a research-backed starting point based on NRPA, ACSM, and ACA standards."},
                  {q:"My program was flagged as Needs Redesign — what do I do?",a:"Open the Program Review, select Redesign as the decision, and a list of redesign ideas will appear based on your program type and what the numbers show. You can also browse the full Redesign Ideas tab in Guide & Resources for 26 detailed strategies with NRPA and IPRA backing."},
                  {q:"What does the Custom program type mean?",a:"Use Custom when none of the 10 standard types fit — for example a multi-site supervisor role or a hybrid program. When you select Custom, type a name for it and enter the workload % that fits your situation."},
                  ].map((r,i)=>(
                    <div key={i} className="rounded-lg border border-slate-200 overflow-hidden">
                      <div className="px-4 py-3 bg-slate-50 text-sm font-semibold text-slate-800 border-b border-slate-100">{r.q}</div>
                      <div className="px-4 py-3 text-sm text-slate-700">{r.a}</div>
                    </div>
                  ))}
                </div>
              </GuideSection>
            </>
          ) : (
            <>
              {/* ── MANAGER HEADER ── */}
              <div className="rounded p-6 text-white" style={{background:"linear-gradient(135deg,#00A9CE 0%,#990066 100%)"}}>
                <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"#ffffff"}}>Manager Training Guide</div>
                <div className="text-2xl font-black mb-2">Leading with Data — {DISTRICT_CONFIG.shortName} Recreation App</div>
                <div className="text-sm opacity-80 mb-4">How to use the dashboard to manage your team, evaluate programs, and communicate results. This guide covers everything you see that staff don't — and how to use it.</div>
                <div className="grid grid-cols-4 gap-2 text-center text-xs">
                  {["Portfolio view","Analytics","Action queues","Admin KPIs"].map(l=>(
                    <div key={l} className="rounded-lg p-2" style={{background:"rgba(255,255,255,0.1)"}}>
                      <div className="opacity-80">{l}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* ── MANAGER vs STAFF VIEW ── */}
              <GuideSection title="What You See That Staff Don't" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-4">When you toggle to Manager View, the dashboard expands significantly. Here's what's added:</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {[
                    {icon:"👁",label:"Full portfolio view",desc:"See every staff member's programs, not just your own. Filter by staff name, area, season, or year in any combination."},
                    {icon:"📊",label:"Health Score (0–100)",desc:"A composite score: Fill rate (35%) + Cost recovery vs. target (35%) + Program mix — % healthy (15%) + Net P/L signal (15%). One number that tells you how the portfolio is doing at a glance."},
                    {icon:"🚨",label:"Needs Attention queue",desc:"Auto-surfaced programs falling below thresholds. Your weekly action list — sorted worst first."},
                    {icon:"↕",label:"Year-over-year comparison",desc:"Each program row shows how fill rate and cost recovery changed vs. the same season last year."},
                    {icon:"💰",label:"Subsidy Burden",desc:"Total dollar amount the district subsidizes — the sum of all program deficits. Useful for budget conversations."},
                  ].map(c=>(
                    <div key={c.label} className="flex gap-3 p-3 rounded-lg bg-slate-50 border border-slate-100">
                      <div className="text-xl shrink-0">{c.icon}</div>
                      <div>
                        <div className="text-sm font-bold text-slate-800">{c.label}</div>
                        <div className="text-xs text-slate-700 mt-0.5">{c.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* ── FILTERS ── */}
              <GuideSection title="Using Filters Strategically" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-3">Every metric, chart, and table updates in real time when you change a filter. Filters are your primary analysis tool.</p>
                <div className="space-y-2">
                  {[
                    {use:"Staff review prep",how:"Filter to one staff member. Every metric — fill rate, cost recovery, status counts, Needs Attention — reflects only their programs. Export CSV for a one-pager to bring to the meeting."},
                    {use:"Season benchmarking",how:"Filter to a single season (e.g. Summer) across all years. The YoY column in Program Detail shows growth or decline for each program. The top/bottom performers update accordingly."},
                    {use:"Area budget review",how:"Filter to one area. Revenue, costs, and capacity utilization reflect only that area. Capacity Utilization shows fill rates sorted highest to lowest so you can immediately see where demand is strongest."},
                    {use:"End-of-year reporting",how:"Clear all filters for the full portfolio view. Health Score, Subsidy Burden, and all aggregates show the complete picture. Use Season Report or Export CSV for documentation."},
                    {use:"Pricing review",how:"Revenue per Participant by Area shows which areas generate more revenue per enrolled person. Use this alongside cost recovery targets from District Standards to identify where fees may warrant adjustment."},
                  ].map((r,i)=>(
                    <div key={i} className="flex gap-3 p-3 rounded-lg border border-slate-100">
                      <div className="shrink-0 mt-0.5"><span className="inline-block bg-slate-800 text-white text-xs font-bold px-2 py-0.5 rounded">{r.use}</span></div>
                      <div className="text-sm text-slate-700">{r.how}</div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* ── READING THE DASHBOARD ── */}
              <GuideSection title="Reading Each Dashboard Section" accent="#00A9CE">
                <div className="space-y-3">
                  {[
                    {title:"KPI Cards (top row)",color:"#5C462B",points:["Avg Fill Rate and Avg Cost Recovery are portfolio-wide averages across all visible programs — they respond to your filters","Total Net P/(L) is combined surplus/deficit at program-cost level, not fund-level","Health distribution: Healthy, Monitor, Needs Redesign counts with a dot showing 'Below 50% Recovery' as a separate flag"]},
                    {title:"Program Snapshot: Budgeted vs. Actual",color:"#00A9CE",points:["Dark bar = actual, lighter bar = budget. The goal: actual revenue and enrollment at or above budget; actual cost at or below","Large gaps are conversation starters — check if actuals have been updated by staff before drawing conclusions","If a program shows $0 actual revenue but it ran, the staff member hasn't updated it yet"]},
                    {title:"Needs Attention Queue",color:"#E35205",points:["Auto-populated with programs meeting one of three conditions: Needs Redesign status, Declining trend, or fill rate below 50%","Sorted by lowest fill rate — worst performers first. Capped at 8 programs","Each program here needs a decision: redesign format, remarket, adjust price, reduce capacity, or sunset"]},
                    {title:"Top & Bottom Performers",color:"#4A6B00",points:["Top 3 and Bottom 3 by fill rate and cost recovery — tells you what's working and what isn't","Click any program name to open it for editing","Bottom performers may be misclassified or missing data — check Program Type and actuals before drawing conclusions"]},
                    {title:"Capacity Utilization by Area",color:"#990066",points:["Areas sorted by fill rate descending — highest demand at top. Green = 70%+, Yellow = 60–69%, Red = below 60%","Cost recovery and net P/(L) shown inline so you see both financial dimensions at once","Waitlist count shown when present — areas with waitlists have proven demand for expansion"]},
                    {title:"Revenue per Participant by Area",color:"#D4850A",points:["Higher figure = more revenue per enrolled person. Community service areas will be lower by design","Overall average in the subheader is your portfolio benchmark","Use alongside cost recovery targets — a low Rev/Participant is fine if the cost recovery target for that area is low"]},
                    {title:"Program Mix by Classification",color:"#64748b",points:["Shows the balance of Community Driven, Revenue Driven, and Both programs","Revenue and net figures per classification frame subsidy discussions: 'We subsidize X% of Community Driven programs totaling $Y'","Too skewed toward revenue-driven may signal under-investment in community benefit; too skewed the other way may create budget pressure"]},
                  ].map(s=>(
                    <div key={s.title} className="rounded-lg border border-slate-100 overflow-hidden">
                      <div className="px-4 py-2.5 text-sm font-bold text-white" style={{backgroundColor:s.color}}>{s.title}</div>
                      <ul className="p-3 space-y-1.5">
                        {s.points.map(pt=>(
                          <li key={pt} className="flex gap-2 text-xs text-slate-700"><span className="shrink-0 mt-0.5" style={{color:s.color}}>›</span>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* ── HEALTH SCORE ── */}
              <GuideSection title="The Health Score — What It Measures" accent="#00A9CE">
                <p className="text-sm text-slate-700 mb-3">A composite 0–100 score combining four key signals. Useful for quick portfolio scanning and board-level communication.</p>
                <table className="w-full text-sm mb-4">
                  <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                    <th className="px-4 py-2 text-left font-semibold">Component</th>
                    <th className="px-4 py-2 text-left font-semibold">Weight</th>
                    <th className="px-4 py-2 text-left font-semibold">What it captures</th>
                  </tr></thead>
                  <tbody>
                    {[
                      {c:"Cost Recovery",     w:"40%",d:"Are programs meeting their service category financial targets? Primary signal — aligned with the 110% fiscal sustainability framework."},
                      {c:"Fill Rate",         w:"35%",d:"Are people showing up? Strong demand signal."},
                      {c:"Program Mix",       w:"10%",d:"What proportion of programs have Healthy status — lowest weight, as it flows from fill rate and CR."},
                      {c:"Net P/L Signal",    w:"15%",d:"Is the portfolio generating surplus or running a loss? Surplus = full credit, scales down for losses."},
                    ].map((r,i)=>(
                      <tr key={r.c} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/50"}`}>
                        <td className="px-4 py-2.5 font-semibold text-slate-800">{r.c}</td>
                        <td className="px-4 py-2.5"><span className="font-mono font-bold text-sm" style={{color:"#ffffff"}}>{r.w}</span></td>
                        <td className="px-4 py-2.5 text-xs text-slate-700">{r.d}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  {[{r:"75–100",l:"Strong",c:"#4A6B00",bg:"#EEF5E0"},{r:"50–74",l:"Developing",c:"#854d0e",bg:"#fef9c3"},{r:"0–49",l:"Needs Attention",c:"#E35205",bg:"#FDF0E6"}].map(b=>(
                    <div key={b.l} className="p-2 rounded-lg border" style={{backgroundColor:b.bg}}>
                      <div className="font-bold" style={{color:b.c}}>{b.r}</div>
                      <div className="text-slate-700 mt-0.5">{b.l}</div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* ── ADMIN TAB ── */}


              {/* ── COACHING STAFF ── */}
              <GuideSection title="Coaching Staff on Data Quality" accent="#990066">
                <p className="text-sm text-slate-700 mb-3">The most common data entry issues and how to address them:</p>
                <div className="space-y-3">
                  {[
                    {issue:"Missing Program Type",impact:"Staff cost allocates as $0 — total program cost is understated, cost recovery looks artificially high",fix:"Ask staff to open the program and select Program Type from the dropdown in the Budgeted section. Cost recalculates immediately."},
                    {issue:"Actuals never updated",impact:"Program shows 0% fill rate and $0 revenue even after running — makes all portfolio averages inaccurate",fix:"Set an expectation: update actuals within 2 weeks of program close. Use the 'Needs Attention' queue — programs with missing actuals often show up here."},
                    {issue:"Capacity left blank",impact:"Fill rate shows 0% for every program that staff member manages",fix:"Ask staff to edit each program and enter the maximum capacity (room size, instructor limit, etc.)."},
                    {issue:"All programs entered under one name",impact:"Filtering by staff member doesn't work; workload distribution is inaccurate",fix:"Staff name on each program must match exactly how staff logged in. If someone uses 'Joe' in one program and 'Joe Smith' in another, they appear as two different people."},
                    {issue:"Revenue not updated after collection",impact:"Net P/(L) is negative even for financially healthy programs",fix:"Remind staff to update Actual Revenue after all payments are processed — not when registration closes, but after the program ends and final collections are confirmed."},
                  ].map((r,i)=>(
                    <div key={i} className="rounded-lg border border-slate-100 overflow-hidden">
                      <div className="px-4 py-2.5 bg-red-50 border-b border-red-100 text-xs font-bold text-red-700">⚠ {r.issue}</div>
                      <div className="p-3 grid grid-cols-1 gap-1 sm:grid-cols-2">
                        <div className="text-xs text-slate-700"><span className="font-semibold text-slate-700">Impact: </span>{r.impact}</div>
                        <div className="text-xs text-slate-700"><span className="font-semibold text-slate-700">Fix: </span>{r.fix}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* ── MANAGER FAQ ── */}
              <GuideSection title="Common Manager Questions" accent="#00A9CE">
                <div className="space-y-3">
                  {[
                    {q:"A program shows Needs Redesign but the staff member says it went great. How do I reconcile that?",a:"Check whether actuals have been updated. If Actual Enrollment and Actual Revenue are still blank or showing budgeted numbers, the status is based on pre-program estimates. Ask the staff member to update their actuals first — then revisit the status."},
                    {q:"The Health Score dropped significantly. What should I look for?",a:"Health Score weights cost recovery most heavily (40%), reflecting the 110% fiscal sustainability framework, then fill rate (35%), net P/L (15%), and program mix (10%). A significant drop usually means enrollment fell, cost recovery slipped below targets, or the ratio of Healthy programs declined. Filter by season or area to isolate which segment pulled the score down."},
                    {q:"How do I prepare for an annual report using this app?",a:"Clear all filters to show the full portfolio. Note the Health Score, total Net P/(L), and Subsidy Burden. Use the Classification Mix section for the community-benefit vs. revenue narrative. Export CSV for a full data appendix. Export Season Report as a PDF summary. Admin → Executive Summary has fund-level P&L."},
                    {q:"A staff member left. What happens to their programs?",a:"Their programs stay in the system under their name. You can edit each program and reassign it to a new staff member by changing the Staff Name field. Alternatively, leave them as-is for historical accuracy and create new entries for the replacement's future work."},
                    {q:"Can I see how a specific program has performed over multiple years?",a:"Yes — use the Multi-Season tab. Search for the program by name and you'll see its enrollment, revenue, fill rate, and cost recovery side-by-side across all seasons it's been offered."},
                    {q:"Where do I find the Capacity Calculator?",a:"Guide & Resources → 🧮 Capacity Calculator tab. Select program type, enter room size or staff count, and get NRPA/ACSM/ACA-backed estimates for all 10 program types. Useful when planning a new program or when you want to help a staff member set a realistic capacity."},
                    {q:"How do redesign suggestions work in the Program Review?",a:"When you or a staff member selects Redesign as the decision in a review, a short list of checkboxes appears — ideas tailored to that program's type, fill rate, and cost recovery. Selected ones save with the review. The full list of 26 strategies with detailed explanations is in Guide & Resources → 🔄 Redesign Ideas."},
                    {q:"The Needs Attention queue shows too many programs — can I limit it?",a:"The queue shows all programs with Needs Redesign or Monitor status with no cap. It's sorted Needs Redesign first, then Monitor, each group by lowest fill rate. Use the staff and area filters at the top of the dashboard to scope it down to a specific team or area."},
                    {q:"How do I override the workload % for a specific program?",a:"In admin view, open the program form and go to the Budgeted or Actuals tab. The workload % field shows the program type default — click into it, delete the number, type whatever % feels right, and tab away. It saves immediately. Staff see this field as read-only."},
                    {q:"What's the difference between the FT Staff Allocation panel and the Workload section?",a:"The FT Staff Allocation panel (always visible at the top of the Manager Dashboard) shows total allocated FT salary cost across the portfolio vs. the 60% target — it's the portfolio-level view. The Workload section in the dashboard is a per-program breakdown showing which programs are consuming the most staff time."},
                    {q:"What's the difference between the Dashboard Net P/(L) and what I see in the Admin Fund Performance tab?",a:"The Dashboard P/(L) is at the program-cost level — it includes allocated FT staff cost, overhead, and facility charges. The Fund Performance tab tracks actual fund-level revenue and expenses from your financial system. They measure different things and will not match."},
                  ].map((r,i)=>(
                    <div key={i} className="rounded-lg border border-slate-200 overflow-hidden">
                      <div className="px-4 py-3 bg-slate-50 text-sm font-semibold text-slate-800 border-b border-slate-100">{r.q}</div>
                      <div className="px-4 py-3 text-sm text-slate-700">{r.a}</div>
                    </div>
                  ))}
                </div>
              </GuideSection>

              {/* ── New Features Guide ── */}
              <GuideSection title="New Features — What's Been Added" accent="#84BD00">
                <p className="text-sm text-slate-700 mb-4">These features were added based on staff feedback. Here's what they do and where to find them.</p>
                <div className="space-y-4">
                  {[
                    {
                      icon:"🧮", title:"Capacity Calculator",
                      where:"Guide & Resources → 🧮 Capacity Calculator tab",
                      what:"Estimates program capacity using NRPA, ACSM, ACA, and IPRA standards for all 10 program types. Staff enter room size (sq ft) or staff count and get conservative/standard/maximum estimates with the source cited.",
                      use:"Use this when planning a new program, when a program feels over- or under-capacitated, or when you need to justify a capacity decision to a supervisor or board."
                    },
                    {
                      icon:"🔄", title:"Redesign Ideas Reference",
                      where:"Guide & Resources → 🔄 Redesign Ideas tab",
                      what:"26 research-backed strategies organized into four categories: Demand/Reach (timing, marketing, audience), Cost/Pricing (fees, cost reduction, format), Major Change (pilots, partnerships, sunset thresholds), and Program-Specific (camps, leagues). Each strategy includes detailed context and NRPA/IPRA/CAPRA citations.",
                      use:"Direct staff here when a program is struggling and they're not sure where to start. The strategies are also available as checkboxes in the Program Review when decision = Redesign."
                    },
                    {
                      icon:"✅", title:"Redesign Suggestions in Program Review",
                      where:"Program Review → Final Decision step, when decision = Redesign",
                      what:"When Redesign is selected, up to 7 checkboxes appear automatically — tailored to the program's type, fill rate, and cost recovery issue. Selected ideas save with the review record. Referencing the full Redesign Ideas tab gives the detailed explanation for each.",
                      use:"Ensures every redesign decision comes with a documented plan, not just a label. Makes the review conversation more concrete."
                    },
                    {
                      icon:"📊", title:"FT Staff Allocation Panel",
                      where:"Manager Dashboard — always visible at the top",
                      what:"Shows total allocated FT staff cost across the portfolio vs. the 60% sustainability target. Two bars (budgeted and actuals) scaled against the 60% target, color-coded green/amber/red. Warns if either exceeds 60%.",
                      use:"Your first check at the start of any planning conversation. If the portfolio is over 60%, the problem is structural and data entry won't fix it — programs need to be repriced, reclassified, or sunset."
                    },
                    {
                      icon:"⚠", title:"Needs Attention Queue (updated)",
                      where:"Manager Dashboard — expandable queue",
                      what:"Now shows all programs with Needs Redesign or Monitor status — no cap on number shown. Sorted Needs Redesign first, then Monitor, each group by fill rate ascending. Count badges in the header show how many of each type.",
                      use:"Replaces the old 8-program cap. Use with the staff/area filters to scope it to a specific team member's work before a 1:1 conversation."
                    },
                    {
                      icon:"✏", title:"Workload % Override (admin only)",
                      where:"Program form → Budgeted or Actuals tab → Workload % field",
                      what:"Managers can now freely edit the workload % for any program type. The field shows the program type default, allows free typing and backspace, and resets to the default if left blank on tab-away. Custom program type starts blank for free entry.",
                      use:"Use when a large program clearly doesn't take the default % of a coordinator's time, or when a small program requires disproportionate effort. Changes the cost calculation immediately."
                    },
                  ].map(f=>(
                    <div key={f.title} className="rounded border border-slate-200 overflow-hidden">
                      <div className="px-4 py-2.5 flex items-center gap-2 border-b border-slate-100" style={{background:"rgba(132,189,0,0.06)"}}>
                        <span className="text-lg">{f.icon}</span>
                        <div>
                          <div className="text-sm font-bold text-slate-700">{f.title}</div>
                          <div className="text-xs text-slate-500">{f.where}</div>
                        </div>
                      </div>
                      <div className="px-4 py-3 space-y-1.5">
                        <div className="text-xs text-slate-600"><span className="font-semibold text-slate-700">What it does: </span>{f.what}</div>
                        <div className="text-xs text-slate-600"><span className="font-semibold text-slate-700">How to use it: </span>{f.use}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </GuideSection>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Guide Section helper ─────────────────────────────────────────────────────
function GuideSection({title,accent,children}) {
  return (
    <div className="rounded-lg border border-slate-200 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100" style={{borderLeft:`4px solid ${accent}`}}>
        <h3 className="font-bold font-semibold text-sm">{title}</h3>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}


// ═══════════════════════════════════════════════════════════════════════════════
// ADMIN MODULE — Complete Rebuild with Real Data
// ═══════════════════════════════════════════════════════════════════════════════



// ─── Redesign suggestions helper ─────────────────────────────────────────────
function getRedesignSuggestions(programType, fillRate, costRecovery, area, decision) {
  const lowFill = parseFloat(fillRate) < 60;
  const lowCR   = parseFloat(costRecovery) < 50;
  const type    = programType || "";
  const dec     = decision || "Redesign";
  const suggestions = [];

  // ── ADJUST: small tweaks — fee, timing, capacity, marketing ──────────────
  if (dec === "Adjust") {
    suggestions.push({id:"timing",    label:"Shift the day or time",          detail:"Scheduling is the #1 barrier to participation (NRPA). Even a one-period shift — Tuesday 6pm to Thursday 5:30pm — can open a different audience. Try before making structural changes."});
    suggestions.push({id:"capacity",  label:"Right-size the capacity",         detail:"If fill rate is under 70%, try reducing capacity to match realistic demand. A 20-spot class at 12 enrolled = 60% fill. That same 12 in a 16-spot class = 75% — Healthy status, no other changes needed."});
    suggestions.push({id:"pricing",   label:"Adjust the fee",                  detail:"If fill rate is healthy but cost recovery is low, the fee may be underpriced. A $5–10 increase per participant often has minimal enrollment impact but meaningfully shifts cost recovery (NRPA)."});
    suggestions.push({id:"marketing", label:"Rewrite the program description", detail:"IPRA best practice: outcome-focused descriptions outperform logistics-focused ones. 'Build confidence in a welcoming group' outperforms 'Mondays 6–7pm, 8 weeks.' A rewrite alone has driven 20–40% registration spikes."});
    suggestions.push({id:"costs",     label:"Trim direct costs",               detail:"Review each cost line for efficiency. Can the instructor rate be adjusted? Are supplies over-ordered? A 10% reduction in direct costs equals a 10% fee increase in cost recovery impact — with no enrollment risk."});
    suggestions.push({id:"event_refresh", label:"Refresh the event experience",   detail:"When an event has run the same way for multiple years, attendance plateaus or declines even with good marketing. Consider adding a new activity station, changing the theme, updating the entertainment, or dropping an element that no longer draws. Small changes signal to past attendees that it is worth coming back."});
    if (type.includes("Camp")) suggestions.push({id:"camp_age", label:"Narrow the age range", detail:"Tighter age bands (2-year spans) produce stronger programming quality, retention, and word-of-mouth. A camp spanning ages 6–14 serves 8 developmental stages poorly."});
    if (type.includes("League")) suggestions.push({id:"league_length", label:"Shorten the season", detail:"Shorter seasons (6–8 weeks vs. 12) reduce commitment barriers and typically increase fill rate. Consider adding a one-day tournament at the end."});
  }

  // ── REDESIGN: structural changes needed ──────────────────────────────────
  else if (dec === "Redesign") {
    if (lowFill) {
      suggestions.push({id:"timing",    label:"Adjust day or time",             detail:"NRPA research shows scheduling is the #1 barrier to participation. Try an alternative time block before making structural changes — it's the lowest-cost test available."});
      suggestions.push({id:"capacity",  label:"Right-size the capacity",         detail:"Reduce capacity to match realistic demand. A 20-spot class at 9 enrollees = 45% fill. Those same 9 in a 14-spot class = 64%. Same program, different number, different status."});
      suggestions.push({id:"marketing", label:"Rewrite the description and remarket", detail:"IPRA: outcome-focused descriptions outperform logistics. Refresh the program name, lead with the benefit, and identify which platform your audience actually uses."});
      suggestions.push({id:"audience",  label:"Re-examine the target audience",  detail:"Programs marketed broadly often underperform those targeted narrowly. Are your current participants matching your intended audience? If not — adjust one or the other."});
      suggestions.push({id:"trial",     label:"Offer a free or discounted trial", detail:"NRPA's Programming Guide cites trials as a top driver of new participant acquisition. One complimentary session or bring-a-friend discount reduces the decision barrier significantly."});
    }
    if (lowCR && !lowFill) {
      suggestions.push({id:"pricing",   label:"Review the fee structure",        detail:"If fill rate is healthy but cost recovery is low, the fee is likely underpriced. NRPA frameworks suggest revenue programs should recover 75–100% of true cost."});
      suggestions.push({id:"costs",     label:"Reduce direct costs",             detail:"Review instructor rates, supply orders, and facility hours. A 10% cost reduction equals a 10% fee increase in cost recovery — with no enrollment risk."});
      suggestions.push({id:"subsidize", label:"Reclassify as Community Driven",  detail:"CAPRA 8.1: intentional subsidization is legitimate when community need is documented. The key is intent — not accident. Reclassify formally if this subsidy is deliberate."});
      suggestions.push({id:"format",    label:"Change the delivery format",      detail:"Contractual delivery, hybrid, or open studio formats can reduce per-session overhead while maintaining or improving the participant experience."});
      suggestions.push({id:"bundle",    label:"Add a premium fee tier",          detail:"A reserved-spot or materials-included tier lets you generate incremental revenue from existing demand without raising the base fee (NRPA peer agency practice)."});
    }
    if (lowFill && lowCR) {
      suggestions.push({id:"pilot",     label:"Scale back to a pilot version",   detail:"Reduce to minimum viable scope — fewer sessions, smaller capacity, lower overhead. Test whether demand exists before committing to a full season."});
      suggestions.push({id:"partner",   label:"Partner with another agency",     detail:"IPRA cooperative programming: co-marketing, shared instructors, or joint registration can simultaneously reduce cost and expand audience."});
      suggestions.push({id:"feedback_loop", label:"Survey current and past participants", detail:"A 3-question exit survey provides more actionable redesign data than any benchmark. Ask: What did you like? What would you change? Would you register again?"});
    }
    if (type.includes("Camp")) suggestions.push({id:"camp_curriculum", label:"Add a specialty curriculum track", detail:"ACA and NRPA: specialty camps consistently outperform general day camps in enrollment growth and cost recovery."});
    if (type.includes("League")) suggestions.push({id:"league_format", label:"Shift to recreational format", detail:"IPRA: recreational leagues attract 30–40% more first-time participants than competitive leagues at the community park district level."});
  }

  // ── PILOT AGAIN: what to adjust for the next pilot run ───────────────────
  else if (dec === "Pilot Again") {
    suggestions.push({id:"timing",     label:"Test a different day or time",     detail:"If the first pilot underperformed, timing may be the variable. Run the next pilot in a different time block before changing the program itself."});
    suggestions.push({id:"capacity",   label:"Adjust pilot capacity",            detail:"Was the first pilot too large (hard to fill) or too small (turned people away)? Calibrate the next run based on actual demand signals from the first."});
    suggestions.push({id:"marketing",  label:"Improve pre-launch marketing",     detail:"Pilot programs often underperform because awareness is low. Give the next run 4–6 weeks of active promotion before registration opens."});
    suggestions.push({id:"feedback_loop", label:"Act on participant feedback",   detail:"Survey everyone who participated in the first pilot — and anyone who registered but didn't continue. Their specific feedback is more valuable than any benchmark."});
    suggestions.push({id:"audience",   label:"Sharpen the target audience",      detail:"Narrow the intended audience for the next run based on who actually showed up to the first. Real demand data beats assumptions."});
    if (type.includes("Camp")) suggestions.push({id:"camp_curriculum", label:"Add or refine a specialty track", detail:"If the first camp pilot was general-format, test a specialty theme in the next run. ACA data shows specialty camps outperform general camps consistently."});
    suggestions.push({id:"costs",      label:"Reduce pilot overhead",            detail:"If cost recovery was low on the first pilot, strip the next run to essentials. Prove demand first — optimize cost structure once the program has a track record."});
  }

  // ── SUNSET REVIEW: what to consider before making the call ───────────────
  else if (dec === "Sunset Review") {
    suggestions.push({id:"sunset_review", label:"Set a clear sunset threshold and timeline", detail:"NRPA lifecycle guidance: define the exact conditions the program must meet next season to continue. A documented threshold protects both the program and the staff managing it from ambiguity."});
    suggestions.push({id:"feedback_loop", label:"Survey participants before closing", detail:"Before sunsetting, ask why. Exit surveys often reveal a fixable issue — wrong time, wrong price, wrong platform — that wasn't visible from the numbers alone."});
    suggestions.push({id:"partner",    label:"Evaluate a partnership model",      detail:"If the program has community value but can't sustain itself financially, explore co-programming with a school, nonprofit, or neighboring park district before sunsetting."});
    suggestions.push({id:"waitlist",   label:"Check for suppressed demand",       detail:"Has there ever been a waitlist? Have participants asked about it? Sometimes programs are sunset because of supply-side problems (price, time, location) not demand problems."});
    suggestions.push({id:"subsidize",  label:"Evaluate intentional subsidization", detail:"CAPRA 8.1: if the program has documented community benefit, a formal subsidy decision may be more appropriate than a sunset. Reclassify with documented rationale."});
    suggestions.push({id:"audience",   label:"Consider a narrower audience scope", detail:"Sometimes a broad program can survive as a smaller, targeted one. A struggling adult fitness class might thrive as a senior-specific or youth-specific format."});
  }

  // Deduplicate and cap at 6
  const seen = new Set();
  const unique = [];
  for (const s of suggestions) {
    if (!seen.has(s.id)) { seen.add(s.id); unique.push(s); }
    if (unique.length >= 6) break;
  }
  return unique;
}

// ─── Capacity Calculator Component ───────────────────────────────────────────
const BGPD_FACILITIES = {
  "Alcott Community Center": {"A":1123,"B":1127,"C":810,"D":810,"E":809,"F":801,"G":810,"H":809,"I":808,"J":809,"LMR":1004,"26":777,"24":778,"6":810,"7":810,"8":823,"9":814,"10":1196,"11":1192,"10-11":2423},
  "Adriane Johnson Amphitheater": {"Stage":1717,"Green Room":475},
  "Golf Community Learning Center": {"Open Turf":29732,"Lobby - Dome":6716,"Lobby - Main Building":333},
  "Fitness Center": {"Yoga Studio":829,"Mind Body Studio":1539,"Mat Studio":910,"Pilates / Reformer Studio":1032,"Multi-Purpose Room":1886,"Group X Room":2715,"Gym":6864,"Conference Room":484,"Spin Room":888,"Boxing Area":196,"Training Room":969},
  "Nature Classroom": {"Exterior Shelter":562,"Classroom":492},
  "Spray N' Play": {"Party Area 1 (Red Canopy)":986,"Party Area 2 (Blue Canopy)":1635,"Party Area 3 (Green Canopy)":728},
  "Amphitheater Concessions Building": {"Concessions":280},
  "Drazner Park Facility": {"Classroom":860},
  "Willow Stream Concessions Building": {"Concessions":431,"Exterior Shelter":617},
  "Community Arts Center": {"Atrium":948,"Stage":2608,"Theater":4304,"3":1022,"4":925,"5":1033,"6":1021,"7":684,"18":539,"19":1435,"20":1980,"21":1404,"20-21 (Full MPR)":3384},
  "Raupp Museum": {"Lower Gallery":1115,"Main Gallery":2211,"Crossroads Gallery":966}
};
// Workload % a program carries (budget basis, falling back to actuals), split primary / co-staff
function programWorkload(p){
  const pick=(px)=>{
    const custom=parseFloat(p[px+"custom_workload"])||0;
    if(custom>0) return custom;
    const t=p[px+"program_type"];
    return t&&t!=="Custom"?(PROGRAM_TYPES.find(x=>x.label===t)?.pct||0)*100:0;
  };
  const total=pick("ant_")||pick("act_");
  const co=p.co_staff_name?Math.min(total,Math.max(0,parseFloat(p.co_staff_workload_pct)||0)):0;
  return {total, primary:total-co, co};
}

// Collapsible section used by Formula Config.  Lives at module level on purpose:
// a component declared inside its parent is rebuilt on every render, which
// drops focus from the box you are typing in and throws the page to the top.
function ConfigSection({step,title,sub,children,right,open=true,onToggle}){
  return (
    <div className="rounded border border-slate-200 bg-white">
      <div className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-3 flex-wrap" style={{background:"#F8F6F2",cursor:onToggle?"pointer":"default"}} onClick={onToggle}>
        <div className="flex items-start gap-3">
          {step!=null&&<span className="shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-black text-white" style={{background:"#5C462B"}}>{step}</span>}
          <div>
            <div className="text-xs font-bold uppercase tracking-widest" style={{color:"#5C462B"}}>{title}{onToggle&&<span className="ml-2 font-normal" style={{color:"#A09080"}}>{open?"▾ hide":"▸ show"}</span>}</div>
            {sub&&<div className="text-xs mt-0.5 max-w-3xl" style={{color:"#8A7A6A"}}>{sub}</div>}
          </div>
        </div>
        {right&&<div onClick={e=>e.stopPropagation()}>{right}</div>}
      </div>
      {open&&<div className="p-4">{children}</div>}
    </div>
  );
}

function FYConfigPanel({db,isManager,programs=[],staffName="",onChanged}){
  const [rows,setRows]=useState([]);
  const [saving,setSaving]=useState(null);
  const [loaded,setLoaded]=useState(false);
  const [fySel,setFySel]=useState("");
  const [msg,setMsg]=useState("");
  // staff costs
  const [staffRows,setStaffRows]=useState({});   // key → {staff_name, loaded_cost, program_share_pct, notes}
  const [savingStaff,setSavingStaff]=useState(null);

  useEffect(()=>{
    Promise.all([
      db.from("fy_config").select("*").order("fiscal_year",{ascending:false}),
      db.from("staff_costs").select("*"),
    ]).then(([{data},{data:sc}])=>{
      setRows(data||[]);
      const m={};(sc||[]).forEach(r=>{m[staffKey(r.staff_name)]=r;});
      setStaffRows(m);
      if(data&&data.length&&!fySel) setFySel(data[0].fiscal_year);
      setLoaded(true);
    });
  },[]);

  const availableYears=YEARS.filter(y=>!rows.find(r=>r.fiscal_year===y));
  const fyRow=rows.find(r=>r.fiscal_year===fySel)||null;
  const flash=(t)=>{setMsg(t);setTimeout(()=>setMsg(""),3500);};

  function addYear(fy){
    if(!fy||rows.find(r=>r.fiscal_year===fy)) return;
    setRows(prev=>[{fiscal_year:fy,ft_salary:97700,facility_rate:3,admin_overhead:0.1,capital_rate_per_hr:0,capital_in_total:false,use_staff_costs:false,compare_enabled:false,proposed_admin_overhead:null,proposed_facility_rate:null,proposed_capital_rate_per_hr:null,proposed_use_staff_costs:true,fee_phase_years:5,fee_step_cap:0.15,growth_goal_pct:0.20,growth_goal_points:2,growth_tiers:{smallMax:20,smallAdd:10,midMax:75,midPct:0.30,largePct:0.20},overhead_worksheet:[],facility_worksheet:{},updated_by:"",_isNew:true},...prev]);
    setFySel(fy);
  }
  function cancelRow(fy){setRows(prev=>prev.filter(r=>r.fiscal_year!==fy));}
  function updateRow(fy,field,val){setRows(prev=>prev.map(r=>r.fiscal_year===fy?{...r,[field]:val}:r));}

  async function saveRow(row,extra={}){
    setSaving(row.fiscal_year);
    const merged={...row,...extra};
    const payload={
      fiscal_year:merged.fiscal_year,
      ft_salary:parseFloat(merged.ft_salary)||97700,
      facility_rate:parseFloat(merged.facility_rate)||3,
      admin_overhead:parseFloat(merged.admin_overhead)||0.1,
      capital_rate_per_hr:parseFloat(merged.capital_rate_per_hr)||0,
      capital_in_total:!!merged.capital_in_total,
      use_staff_costs:!!merged.use_staff_costs,
      compare_enabled:!!merged.compare_enabled,
      proposed_admin_overhead:merged.proposed_admin_overhead===""||merged.proposed_admin_overhead==null?null:parseFloat(merged.proposed_admin_overhead),
      proposed_facility_rate:merged.proposed_facility_rate===""||merged.proposed_facility_rate==null?null:parseFloat(merged.proposed_facility_rate),
      proposed_capital_rate_per_hr:merged.proposed_capital_rate_per_hr===""||merged.proposed_capital_rate_per_hr==null?null:parseFloat(merged.proposed_capital_rate_per_hr),
      proposed_use_staff_costs:merged.proposed_use_staff_costs!==false,
      fee_phase_years:parseInt(merged.fee_phase_years)>0?parseInt(merged.fee_phase_years):5,
      fee_step_cap:merged.fee_step_cap===""||merged.fee_step_cap==null?0.15:parseFloat(merged.fee_step_cap),
      growth_goal_pct:merged.growth_goal_pct===""||merged.growth_goal_pct==null?0.20:parseFloat(merged.growth_goal_pct),
      growth_goal_points:parseInt(merged.growth_goal_points)>0?parseInt(merged.growth_goal_points):2,
      growth_tiers:(t=>({smallMax:parseInt(t.smallMax)||20,smallAdd:parseInt(t.smallAdd)||10,midMax:parseInt(t.midMax)||75,midPct:parseFloat(t.midPct)||0.30,largePct:parseFloat(t.largePct)||0.20}))(merged.growth_tiers&&typeof merged.growth_tiers==="object"?merged.growth_tiers:{}),
      overhead_worksheet:Array.isArray(merged.overhead_worksheet)?merged.overhead_worksheet:[],
      facility_worksheet:merged.facility_worksheet&&typeof merged.facility_worksheet==="object"?merged.facility_worksheet:{},
      updated_by:staffName||"",
    };
    const{error}=await db.from("fy_config").upsert(payload,{onConflict:"fiscal_year"});
    if(error){flash("Save failed: "+error.message);}
    else{
      setRows(prev=>prev.map(r=>r.fiscal_year===row.fiscal_year?{...r,...payload,_isNew:false}:r));
      _fyConfig[payload.fiscal_year]={...(_fyConfig[payload.fiscal_year]||{}),...payload};
      flash(`FY ${payload.fiscal_year} saved`);
      if(onChanged) onChanged();
    }
    setSaving(null);
  }

  // ── Programs in the selected FY (budget basis) ──
  const fyProgs=useMemo(()=>programs.filter(p=>!p.is_archived&&!p.is_deleted&&String(p.year||"")===String(fySel||"")),[programs,fySel]);
  const directBudget=useMemo(()=>fyProgs.reduce((s,p)=>s+calcCR(p,"ant_").direct,0),[fyProgs]);
  const directActual=useMemo(()=>fyProgs.reduce((s,p)=>s+calcCR(p,"act_").direct,0),[fyProgs]);
  const facHoursBudget=useMemo(()=>fyProgs.reduce((s,p)=>s+(parseFloat(p.ant_facility_hours)||0),0),[fyProgs]);

  // ── Workload sum test per staff member ──
  const staffAlloc=useMemo(()=>{
    const map={};
    const add=(name,pct,prog)=>{
      const k=staffKey(name); if(!k) return;
      if(!map[k]) map[k]={name,pct:0,programs:[]};
      map[k].pct+=pct; map[k].programs.push({name:prog.name,pct});
    };
    fyProgs.forEach(p=>{
      const w=programWorkload(p);
      if(p.staff_name) add(p.staff_name,w.primary,p);
      if(p.co_staff_name&&w.co>0) add(p.co_staff_name,w.co,p);
    });
    // include staff on file with no programs this FY
    Object.values(staffRows).forEach(r=>{const k=staffKey(r.staff_name); if(!map[k]) map[k]={name:r.staff_name,pct:0,programs:[]};});
    const cfg=getFyConfig(fySel);
    return Object.values(map).map(m=>{
      const sc=staffRows[staffKey(m.name)]||{};
      const loaded=parseFloat(sc.loaded_cost)||0;
      const share=sc.program_share_pct!=null&&sc.program_share_pct!==""?parseFloat(sc.program_share_pct):100;
      const costBasis=loaded>0?loaded:cfg.ftSalary;
      const allocated$=costBasis*m.pct/100;
      const unalloc$=Math.max(0,costBasis*(share-m.pct)/100);
      const flag=share<=0?"excluded":m.pct>share+0.5?"over":m.pct<share*0.7?"under":"ok";
      return {...m,loaded,share,costBasis,allocated$,unalloc$,flag,onFile:loaded>0,notes:sc.notes||""};
    })
    // Program share 0 = not program staff (superintendents, directors): their cost belongs in the overhead pool, not here
    .filter(r=>!(r.share<=0&&r.pct<=0.001))
    .sort((a,b)=>b.pct-a.pct);
  },[fyProgs,staffRows,fySel,rows]);
  const totals=useMemo(()=>staffAlloc.filter(r=>r.share>0).reduce((t,r)=>({loaded:t.loaded+r.costBasis,alloc:t.alloc+r.allocated$,unalloc:t.unalloc+r.unalloc$}),{loaded:0,alloc:0,unalloc:0}),[staffAlloc]);

  function editStaff(name,field,val){
    const k=staffKey(name);
    setStaffRows(prev=>({...prev,[k]:{...(prev[k]||{staff_name:name}),staff_name:prev[k]?.staff_name||name,[field]:val,_dirty:true}}));
  }
  async function saveStaff(name){
    const k=staffKey(name); const r=staffRows[k]; if(!r) return;
    setSavingStaff(k);
    const payload={staff_name:r.staff_name||name,loaded_cost:parseFloat(r.loaded_cost)||0,program_share_pct:r.program_share_pct===""||r.program_share_pct==null?100:parseFloat(r.program_share_pct),notes:r.notes||"",updated_by:staffName||"",updated_at:new Date().toISOString()};
    const {error}=await db.from("staff_costs").upsert(payload,{onConflict:"staff_name"});
    if(error) flash("Save failed: "+error.message);
    else{
      _staffCosts[k]=payload;
      setStaffRows(prev=>({...prev,[k]:{...payload}}));
      flash(`${payload.staff_name} saved`);
      if(onChanged) onChanged();
    }
    setSavingStaff(null);
  }

  // ── Overhead worksheet (indirect pool → rate) ──
  const ws=Array.isArray(fyRow?.overhead_worksheet)?fyRow.overhead_worksheet:[];
  const setWs=(next)=>updateRow(fySel,"overhead_worksheet",next);
  const poolTotal=ws.reduce((s,l)=>s+(parseFloat(l.amount)||0),0);
  const poolBase=directBudget>0?directBudget:directActual;
  const poolRate=poolBase>0?poolTotal/poolBase:0;
  const DEFAULT_LINES=[
    "Recreation administration salaries and benefits (director, superintendents, admin assistants)",
    "Unallocated FT program staff salary (from the workload table below)",
    "Marketing and communications allocated to recreation",
    "Registration software and credit card fees",
    "Finance, HR and IT services allocated to recreation",
    "Insurance, legal, audit allocated to recreation",
    "Training, memberships, conferences",
  ];

  // ── Facility worksheet ──
  const fw=fyRow?.facility_worksheet&&typeof fyRow.facility_worksheet==="object"?fyRow.facility_worksheet:{};
  const setFw=(k,v)=>updateRow(fySel,"facility_worksheet",{...fw,[k]:v});
  const fwHours=parseFloat(fw.program_hours)||facHoursBudget||0;
  const fwOpRate=fwHours>0?(parseFloat(fw.operating_cost)||0)/fwHours:0;
  const fwCapRate=fwHours>0?(parseFloat(fw.capital_cost)||0)/fwHours:0;

  const $=n=>"$"+Math.round(n||0).toLocaleString();
  const inputCls="text-sm rounded border border-slate-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-blue-300";
  const [openSec,setOpenSec]=useState({rates:true});
  const toggleSec=k=>setOpenSec(o=>({...o,[k]:!o[k]}));
  const Section=ConfigSection;   // module level so typing in a worksheet never remounts the section

  if(!loaded) return <div className="p-6 text-sm text-slate-500">Loading formula config…</div>;

  return(
    <div className="p-5 space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest" style={{color:"#5C462B"}}>Formula Configuration</div>
          <div className="text-xs mt-0.5" style={{color:"#A09080"}}>Set the rates once a year in May from the adopted budget.  Use the worksheets any time to test what they should be.</div>
        </div>
        <div className="flex items-center gap-2">
          {msg&&<span className="text-xs font-bold px-2 py-1 rounded" style={{background:"#EEF5E0",color:"#4A6B00"}}>{msg}</span>}
          {availableYears.length>0
            ?<select defaultValue="" onChange={e=>{if(e.target.value){addYear(e.target.value);e.target.value="";}}}
                className="text-xs rounded border border-slate-200 px-2 py-1.5 bg-white" style={{color:"#5C462B"}}>
                <option value="">+ Add Year…</option>
                {availableYears.map(y=><option key={y} value={y}>FY {y}</option>)}
              </select>
            :<span className="text-xs" style={{color:"#A09080"}}>All years configured</span>}
        </div>
      </div>

      {/* 1. Rates per FY */}
      <div className="rounded px-4 py-3 text-xs space-y-1" style={{background:"#E6F6FB",border:"1px solid rgba(0,169,206,0.25)",color:"#3d2b1a"}}>
        <div className="font-bold" style={{color:"#007A99"}}>How this page works</div>
        <div><b>Step 1</b> is the only thing that changes what staff see.  Cost recovery everywhere in the app = revenue ÷ (direct cost × (1 + overhead) + FT salary × workload % + facility hours × $/hr).  The four numbers in that formula live in the step 1 table.</div>
        <div><b>Steps 2 to 4</b> are checks and worksheets.  They help you work out what the rates should be, and saving them changes nothing in the formula.</div>
        <div><b>Step 5</b> holds proposed rates.  You can preview them side by side for managers, and when you are ready, Adopt copies them into step 1 for that year.</div>
        <div>Each year gets its own row.  Add the next fiscal year in May from the adopted budget; years are offered up to three ahead.</div>
      </div>

      <Section step={1} title="Rates in use now, by fiscal year" sub="These four rates drive every cost recovery number in the app.  Default FT salary is used for any staff member with no loaded cost on file.  Facility is the utility cost per program hour.  Infrastructure $/hr is a capital set aside per facility hour: leave it at 0 until the district decides to use it, and tick the box only if it should count in the total cost and the fees.  Loaded staff costs switches the formula from the default salary to each person's own cost from step 2.  Save is per row.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-xs text-slate-500 uppercase tracking-wider">
                <th className="px-3 py-2 text-left">Fiscal Year</th>
                <th className="px-3 py-2 text-left">Default FT Salary ($)</th>
                <th className="px-3 py-2 text-left">Facility ($/hr)</th>
                <th className="px-3 py-2 text-left">Overhead (%)</th>
                <th className="px-3 py-2 text-left">Infrastructure ($/hr)</th>
                <th className="px-3 py-2 text-left">Capital in total cost</th>
                <th className="px-3 py-2 text-left">Loaded staff costs</th>
                <th className="px-3 py-2 text-left" title="A fee never rises more than this in one year">Fee cap (%/yr)</th>
                <th className="px-3 py-2 text-left" title="A program that cannot reach its target floor within this many years at the cap goes to sunset review">Phase in (yrs)</th>
                <th className="px-3 py-2 text-left" title="How many a staff member needs each year, counting each new program that has run and each earmarked program that grows by the threshold">Growth goal (per yr)</th>
                <th className="px-3 py-2 text-left"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row=>(
                <tr key={row.fiscal_year} className={`border-t border-slate-100 ${row.fiscal_year===fySel?"bg-blue-50":"hover:bg-slate-50"}`} onClick={()=>setFySel(row.fiscal_year)}>
                  <td className="px-3 py-2 font-semibold cursor-pointer" style={{color:"#5C462B"}}>
                    FY {row.fiscal_year}
                    {row._isNew&&<span className="ml-1.5 text-xs font-normal px-1.5 py-0.5 rounded" style={{background:"#E6F6FB",color:"#00A9CE"}}>New</span>}
                  </td>
                  <td className="px-3 py-2"><input type="number" value={row.ft_salary||""} onChange={e=>updateRow(row.fiscal_year,"ft_salary",e.target.value)} className={inputCls+" w-28"}/></td>
                  <td className="px-3 py-2"><input type="number" step="0.01" value={row.facility_rate??""} onChange={e=>updateRow(row.fiscal_year,"facility_rate",e.target.value)} className={inputCls+" w-20"}/></td>
                  <td className="px-3 py-2"><input type="number" step="0.1" value={row.admin_overhead!==undefined&&row.admin_overhead!==null?parseFloat((row.admin_overhead*100).toFixed(1)):""} onChange={e=>updateRow(row.fiscal_year,"admin_overhead",(parseFloat(e.target.value)||0)/100)} className={inputCls+" w-20"}/></td>
                  <td className="px-3 py-2"><input type="number" step="0.01" value={row.capital_rate_per_hr??""} onChange={e=>updateRow(row.fiscal_year,"capital_rate_per_hr",e.target.value)} className={inputCls+" w-20"}/></td>
                  <td className="px-3 py-2">
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input type="checkbox" checked={!!row.capital_in_total} onChange={e=>updateRow(row.fiscal_year,"capital_in_total",e.target.checked)}/>
                      {row.capital_in_total?"Included in CR and fees":"Shown alongside only"}
                    </label>
                  </td>
                  <td className="px-3 py-2">
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input type="checkbox" checked={!!row.use_staff_costs} onChange={e=>updateRow(row.fiscal_year,"use_staff_costs",e.target.checked)}/>
                      {row.use_staff_costs?"In use":"Off (default salary)"}
                    </label>
                  </td>
                  <td className="px-3 py-2"><input type="number" step="1" min="0" value={row.fee_step_cap!==undefined&&row.fee_step_cap!==null&&row.fee_step_cap!==""?Math.round(parseFloat(row.fee_step_cap)*100):15} onChange={e=>updateRow(row.fiscal_year,"fee_step_cap",(parseFloat(e.target.value)||0)/100)} className={inputCls+" w-16"}/></td>
                  <td className="px-3 py-2"><input type="number" step="1" min="1" value={row.fee_phase_years??5} onChange={e=>updateRow(row.fiscal_year,"fee_phase_years",e.target.value)} className={inputCls+" w-16"}/></td>
                  <td className="px-3 py-2"><input type="number" step="1" min="1" value={row.growth_goal_points??2} onChange={e=>updateRow(row.fiscal_year,"growth_goal_points",e.target.value)} className={inputCls+" w-16"}/></td>

                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <button onClick={e=>{e.stopPropagation();saveRow(row);}} disabled={saving===row.fiscal_year}
                        className="text-xs font-bold px-3 py-1.5 transition disabled:opacity-50"
                        style={{background:"#84BD00",color:"#fff",borderRadius:"2px",border:"none"}}>
                        {saving===row.fiscal_year?"Saving...":"Save"}
                      </button>
                      {row._isNew&&<button onClick={e=>{e.stopPropagation();cancelRow(row.fiscal_year);}} className="text-xs font-bold px-2 py-1.5" style={{background:"none",border:"1px solid #E35205",color:"#E35205",borderRadius:"2px"}}>✕</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length===0&&<div className="py-8 text-center text-sm text-slate-400">No fiscal years configured yet.  Add one above.</div>}
        </div>
        {fyRow&&(()=>{
          const t={smallMax:20,smallAdd:10,midMax:75,midPct:0.30,largePct:0.20,...(fyRow.growth_tiers&&typeof fyRow.growth_tiers==="object"?fyRow.growth_tiers:{})};
          const setT=(k,v)=>updateRow(fySel,"growth_tiers",{...t,[k]:v});
          const num=(k,w="w-16",pct=false)=><input type="number" step="1" min="0" value={pct?Math.round((parseFloat(t[k])||0)*100):(t[k]??"")} onChange={e=>setT(k,pct?(parseFloat(e.target.value)||0)/100:(parseInt(e.target.value)||0))} className={inputCls+" "+w+" inline-block mx-1"}/>;
          return (
            <div className="mt-3 rounded border border-slate-200 p-3 text-xs text-slate-700" style={{background:"#FBFAF7"}}>
              <div className="font-bold text-slate-800 mb-1">Growth bar for an earmarked program · FY {fySel}</div>
              <div className="leading-7">
                Last year under {num("smallMax")} enrolled: add at least {num("smallAdd")} people.&nbsp;
                {t.smallMax} to {num("midMax")}: grow {num("midPct","w-16",true)}% or more.&nbsp;
                Over {t.midMax}: grow {num("largePct","w-16",true)}% or more.
              </div>
              <div className="mt-1" style={{color:"#8A7A6A"}}>Percent growth on a small class is noise (two people on ten is 20%), so small classes owe a head count.  Mid size programs usually have room for another section, so they carry the steepest percent.  20% a year is the standard definition of high growth for any organization, and on a large program it is a lot of people.  Save the row above to keep changes.</div>
            </div>
          );
        })()}
        <div className="text-xs mt-2" style={{color:"#8A7A6A"}}>Click a year to work on it in steps 2 to 5.  Working on: <b>FY {fySel||"—"}</b></div>
      </Section>

      {fyRow&&(
        <>
          {/* 2. Staff loaded cost and workload sum test */}
          <Section step={2} open={!!openSec.staff} onToggle={()=>toggleSec("staff")} title={`Check that each person's program time adds up · FY ${fySel}`}
            sub="Allocated is what the workload percentages on a person's programs add up to.  Program share is how much of their year is program work at all (100 for a program supervisor; 0 for superintendents and directors, whose cost belongs in overhead).  Loaded cost is salary plus IMRF, FICA and health; it is only used in the formula when the loaded staff costs switch in step 1 is on.  Save is per person.">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider">
                    <th className="px-2 py-2 text-left">Staff</th>
                    <th className="px-2 py-2 text-right">Loaded cost ($)</th>
                    <th className="px-2 py-2 text-right">Program share (%)</th>
                    <th className="px-2 py-2 text-right">Allocated (%)</th>
                    <th className="px-2 py-2 text-right">Allocated ($)</th>
                    <th className="px-2 py-2 text-right">Unallocated ($)</th>
                    <th className="px-2 py-2 text-left">Status</th>
                    <th className="px-2 py-2 text-left">Programs</th>
                    <th className="px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {staffAlloc.map(r=>{
                    const k=staffKey(r.name); const sr=staffRows[k]||{};
                    const color=r.flag==="over"?"#E35205":r.flag==="under"?"#8A5E00":r.flag==="excluded"?"#A09080":"#4A6B00";
                    const text=r.flag==="excluded"?"Not program staff (share 0) — cost goes to the overhead pool":r.flag==="over"?`Over by ${(r.pct-r.share).toFixed(1)} pts`:r.flag==="under"?`${(r.share-r.pct).toFixed(1)} pts of program time not on any program`:"Adds up";
                    return (
                      <tr key={k} className="border-t border-slate-100 align-top">
                        <td className="px-2 py-2 font-semibold text-slate-800">{r.name}{!r.onFile&&<div className="font-normal" style={{color:"#A09080"}}>using default salary</div>}</td>
                        <td className="px-2 py-2 text-right"><input type="number" value={sr.loaded_cost??""} placeholder={String(Math.round(getFyConfig(fySel).ftSalary))} onChange={e=>editStaff(r.name,"loaded_cost",e.target.value)} className={inputCls+" w-24 text-right"}/></td>
                        <td className="px-2 py-2 text-right"><input type="number" value={sr.program_share_pct??""} placeholder="100" onChange={e=>editStaff(r.name,"program_share_pct",e.target.value)} className={inputCls+" w-16 text-right"}/></td>
                        <td className="px-2 py-2 text-right font-mono font-bold" style={{color}}>{r.pct.toFixed(1)}%</td>
                        <td className="px-2 py-2 text-right font-mono">{$(r.allocated$)}</td>
                        <td className="px-2 py-2 text-right font-mono" style={{color:r.unalloc$>0?"#8A5E00":"#A09080"}}>{$(r.unalloc$)}</td>
                        <td className="px-2 py-2 font-semibold" style={{color}}>{text}</td>
                        <td className="px-2 py-2 text-slate-600" title={r.programs.map(p=>`${p.name}: ${p.pct.toFixed(1)}%`).join("\n")}>{r.programs.length} program{r.programs.length!==1?"s":""}</td>
                        <td className="px-2 py-2">{sr._dirty&&<button onClick={()=>saveStaff(r.name)} disabled={savingStaff===k} className="text-xs font-bold px-2 py-1 disabled:opacity-50" style={{background:"#84BD00",color:"#fff",borderRadius:"2px",border:"none"}}>{savingStaff===k?"…":"Save"}</button>}</td>
                      </tr>
                    );
                  })}
                  <tr className="border-t-2 border-slate-200 font-bold text-slate-800">
                    <td className="px-2 py-2">Total ({staffAlloc.length} staff)</td>
                    <td className="px-2 py-2 text-right font-mono">{$(totals.loaded)}</td>
                    <td></td><td></td>
                    <td className="px-2 py-2 text-right font-mono">{$(totals.alloc)}</td>
                    <td className="px-2 py-2 text-right font-mono" style={{color:"#8A5E00"}}>{$(totals.unalloc)}</td>
                    <td colSpan={3} className="px-2 py-2 font-normal text-slate-600">Unallocated salary is real cost that no program carries.  Either put it in the overhead pool in step 3 (the "use" button there does it) or raise workload percentages until this column is near zero.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Section>

          {/* 3. Overhead worksheet */}
          <Section step={3} open={!!openSec.overhead} onToggle={()=>toggleSec("overhead")} title={`Work out the overhead rate · FY ${fySel}`}
            sub="List the indirect costs that support programs (administration salaries, marketing, software, finance and HR support, insurance).  The app divides the pool by direct program cost to get a rate.  Every $450K in the pool is about 10 points on $4.5M of direct cost.  Nothing here changes the rate in use; the blue button sends the result to step 5."
            right={<button onClick={()=>setWs([...ws,...DEFAULT_LINES.filter(l=>!ws.find(x=>x.label===l)).map(l=>({label:l,amount:""}))])} className="text-xs font-bold px-2 py-1 rounded" style={{background:"#E6F6FB",color:"#007A99",border:"1px solid rgba(0,169,206,0.35)"}}>Add standard lines</button>}>
            <div className="space-y-1.5">
              {ws.map((l,i)=>(
                <div key={i} className="flex items-center gap-2">
                  <input value={l.label||""} onChange={e=>setWs(ws.map((x,j)=>j===i?{...x,label:e.target.value}:x))} placeholder="Cost line" className={inputCls+" flex-1"}/>
                  <span className="text-xs text-slate-500">$</span>
                  <input type="number" value={l.amount??""} onChange={e=>setWs(ws.map((x,j)=>j===i?{...x,amount:e.target.value}:x))} className={inputCls+" w-32 text-right"}/>
                  {l.label===DEFAULT_LINES[1]&&totals.unalloc>0&&<button onClick={()=>setWs(ws.map((x,j)=>j===i?{...x,amount:Math.round(totals.unalloc)}:x))} className="text-xs font-bold" style={{color:"#007A99",background:"none",border:"none",cursor:"pointer"}}>use {$(totals.unalloc)}</button>}
                  <button onClick={()=>setWs(ws.filter((_,j)=>j!==i))} className="text-xs" style={{color:"#E35205",background:"none",border:"none",cursor:"pointer"}}>✕</button>
                </div>
              ))}
              <button onClick={()=>setWs([...ws,{label:"",amount:""}])} className="text-xs font-bold" style={{color:"#007A99",background:"none",border:"none",cursor:"pointer",padding:0}}>+ Add line</button>
            </div>
            <div className="mt-3 rounded px-3 py-2 text-xs grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4" style={{background:"#F8F6F2",color:"#3d2b1a"}}>
              <div><div className="text-slate-500">Indirect pool</div><div className="font-mono font-bold">{$(poolTotal)}</div></div>
              <div><div className="text-slate-500">Direct program cost ({directBudget>0?"budget":"actuals"})</div><div className="font-mono font-bold">{$(poolBase)}</div></div>
              <div><div className="text-slate-500">Computed overhead rate</div><div className="font-mono font-bold" style={{color:"#007A99"}}>{(poolRate*100).toFixed(1)}%</div></div>
              <div><div className="text-slate-500">Rate in use now</div><div className="font-mono font-bold">{((parseFloat(fyRow.admin_overhead)||0)*100).toFixed(1)}%</div></div>
            </div>
            <div className="flex items-center gap-2 mt-3">
              <button onClick={()=>saveRow(fyRow,{proposed_admin_overhead:poolRate})} disabled={!poolBase||saving===fySel} className="text-xs font-bold px-3 py-1.5 disabled:opacity-50" style={{background:"#00A9CE",color:"#fff",borderRadius:"2px",border:"none"}}>Send {(poolRate*100).toFixed(1)}% to step 5 as the proposed overhead rate</button>
              <button onClick={()=>saveRow(fyRow)} disabled={saving===fySel} className="text-xs font-bold px-3 py-1.5 disabled:opacity-50" style={{background:"#fff",color:"#5C462B",borderRadius:"2px",border:"1px solid rgba(92,70,43,0.3)"}}>Save these lines (rates unchanged)</button>
            </div>
          </Section>

          {/* 4. Facility worksheet */}
          <Section step={4} open={!!openSec.facility} onToggle={()=>toggleSec("facility")} title={`Work out facility and infrastructure rates · FY ${fySel}`}
            sub="The $3/hr in use is the measured utility cost per program hour and stays as is.  Use this only to test a fuller facility charge (custodial, maintenance, parks staff time) or to size the infrastructure reinvestment rate: annual capital set aside divided by program hours.  Nothing here changes the rates in use; the blue button sends the results to step 5.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="text-xs text-slate-700">Facility operating cost for programs ($/yr)
                <input type="number" value={fw.operating_cost??""} onChange={e=>setFw("operating_cost",e.target.value)} className={inputCls+" w-full mt-1"}/></label>
              <label className="text-xs text-slate-700">Annual capital set aside ($/yr)
                <input type="number" value={fw.capital_cost??""} onChange={e=>setFw("capital_cost",e.target.value)} className={inputCls+" w-full mt-1"}/></label>
              <label className="text-xs text-slate-700">Program hours per year
                <input type="number" value={fw.program_hours??""} placeholder={String(Math.round(facHoursBudget))} onChange={e=>setFw("program_hours",e.target.value)} className={inputCls+" w-full mt-1"}/>
                <span className="text-slate-500">Blank = {Math.round(facHoursBudget).toLocaleString()} budgeted hours across FY {fySel} programs</span></label>
            </div>
            <div className="mt-3 rounded px-3 py-2 text-xs grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4" style={{background:"#F8F6F2",color:"#3d2b1a"}}>
              <div><div className="text-slate-500">Computed facility rate</div><div className="font-mono font-bold" style={{color:"#007A99"}}>${fwOpRate.toFixed(2)}/hr</div></div>
              <div><div className="text-slate-500">In use now</div><div className="font-mono font-bold">${(parseFloat(fyRow.facility_rate)||0).toFixed(2)}/hr</div></div>
              <div><div className="text-slate-500">Computed infrastructure rate</div><div className="font-mono font-bold" style={{color:"#007A99"}}>${fwCapRate.toFixed(2)}/hr</div></div>
              <div><div className="text-slate-500">In use now</div><div className="font-mono font-bold">${(parseFloat(fyRow.capital_rate_per_hr)||0).toFixed(2)}/hr</div></div>
            </div>
            <div className="flex items-center gap-2 mt-3 flex-wrap">
              <button onClick={()=>saveRow(fyRow,{proposed_facility_rate:Math.round(fwOpRate*100)/100,proposed_capital_rate_per_hr:Math.round(fwCapRate*100)/100})} disabled={!fwHours||saving===fySel} className="text-xs font-bold px-3 py-1.5 disabled:opacity-50" style={{background:"#00A9CE",color:"#fff",borderRadius:"2px",border:"none"}}>Send both to step 5 as proposed rates</button>
              <button onClick={()=>saveRow(fyRow)} disabled={saving===fySel} className="text-xs font-bold px-3 py-1.5 disabled:opacity-50" style={{background:"#fff",color:"#5C462B",borderRadius:"2px",border:"1px solid rgba(92,70,43,0.3)"}}>Save these numbers (rates unchanged)</button>
              <span className="text-xs" style={{color:"#8A7A6A"}}>Proposed rates only show in the step 5 preview until adopted.</span>
            </div>
          </Section>
          {/* 1b. Proposed method — side by side preview */}
          <Section step={5} open={!!openSec.proposed} onToggle={()=>toggleSec("proposed")} title={`Try new rates side by side, then adopt · FY ${fySel}`}
            sub="The worksheets in steps 3 and 4 drop their results in here, or type rates yourself.  Blank means same as today.  Turn on the preview and managers see the proposed cost recovery next to today's on the Fee Report, each program's Summary tab and the Pricing tab.  Nothing staff see changes until you click Adopt.">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 items-end">
              <label className="text-xs text-slate-700">Overhead (%)
                <input type="number" step="0.1" value={fyRow.proposed_admin_overhead==null||fyRow.proposed_admin_overhead===""?"":parseFloat((fyRow.proposed_admin_overhead*100).toFixed(1))} placeholder={((parseFloat(fyRow.admin_overhead)||0)*100).toFixed(1)} onChange={e=>updateRow(fySel,"proposed_admin_overhead",e.target.value===""?"":(parseFloat(e.target.value)||0)/100)} className={inputCls+" w-full mt-1"}/></label>
              <label className="text-xs text-slate-700">Facility ($/hr)
                <input type="number" step="0.01" value={fyRow.proposed_facility_rate??""} placeholder={String(fyRow.facility_rate??3)} onChange={e=>updateRow(fySel,"proposed_facility_rate",e.target.value)} className={inputCls+" w-full mt-1"}/></label>
              <label className="text-xs text-slate-700">Infrastructure ($/hr)
                <input type="number" step="0.01" value={fyRow.proposed_capital_rate_per_hr??""} placeholder={String(fyRow.capital_rate_per_hr??0)} onChange={e=>updateRow(fySel,"proposed_capital_rate_per_hr",e.target.value)} className={inputCls+" w-full mt-1"}/></label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pb-2">
                <input type="checkbox" checked={fyRow.proposed_use_staff_costs!==false} onChange={e=>updateRow(fySel,"proposed_use_staff_costs",e.target.checked)}/>
                Use loaded staff costs
              </label>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer pb-2" style={{color:fyRow.compare_enabled?"#8A5E00":"#5C462B"}}>
                <input type="checkbox" checked={!!fyRow.compare_enabled} onChange={e=>updateRow(fySel,"compare_enabled",e.target.checked)}/>
                Show the preview to managers
              </label>
            </div>
            {(()=>{
              const cur=fyProgs.reduce((t,p)=>{const c=calcCR(p,"act_");return {rev:t.rev+c.revenue,cost:t.cost+c.total};},{rev:0,cost:0});
              const pr=fyProgs.reduce((t,p)=>{const c=calcCR(p,"act_","proposed");return {cost:t.cost+c.total};},{cost:0});
              const withAct=fyProgs.filter(p=>calcCR(p,"act_").total>0).length;
              if(!withAct) return null;
              return (
                <div className="mt-3 rounded px-3 py-2 text-xs grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4" style={{background:"#FBF4E6",color:"#3d2b1a"}}>
                  <div><div className="text-slate-500">Programs with actuals</div><div className="font-mono font-bold">{withAct}</div></div>
                  <div><div className="text-slate-500">Total cost, current method</div><div className="font-mono font-bold">{$(cur.cost)}</div></div>
                  <div><div className="text-slate-500">Total cost, proposed</div><div className="font-mono font-bold" style={{color:"#8A5E00"}}>{$(pr.cost)}</div></div>
                  <div><div className="text-slate-500">Overall CR, current → proposed</div><div className="font-mono font-bold">{cur.cost>0?(cur.rev/cur.cost*100).toFixed(1):"0"}% → <span style={{color:"#8A5E00"}}>{pr.cost>0?(cur.rev/pr.cost*100).toFixed(1):"0"}%</span></div></div>
                </div>
              );
            })()}
            <div className="flex items-center gap-2 mt-3 flex-wrap">
              <button onClick={()=>saveRow(fyRow)} disabled={saving===fySel} className="text-xs font-bold px-3 py-1.5 disabled:opacity-50" style={{background:"#84BD00",color:"#fff",borderRadius:"2px",border:"none"}}>Save proposed rates (preview only)</button>
              <button onClick={()=>{
                  if(!window.__adoptConfirm||window.__adoptConfirm!==fySel){window.__adoptConfirm=fySel;flash("Click Adopt again to make the proposed rates the current method for FY "+fySel);return;}
                  window.__adoptConfirm=null;
                  const pc=getFyConfig(fySel,"proposed");
                  saveRow(fyRow,{admin_overhead:pc.adminOverhead,facility_rate:pc.facilityRate,capital_rate_per_hr:pc.capitalRate,capital_in_total:pc.capitalRate>0?true:!!fyRow.capital_in_total,use_staff_costs:pc.useStaffCosts,compare_enabled:false,proposed_admin_overhead:null,proposed_facility_rate:null,proposed_capital_rate_per_hr:null});
                }} disabled={saving===fySel} className="text-xs font-bold px-3 py-1.5 disabled:opacity-50" style={{background:"#fff",color:"#E35205",borderRadius:"2px",border:"1px solid #E35205"}}>Adopt proposed as current method</button>
              <span className="text-xs" style={{color:"#8A7A6A"}}>Adopting replaces the current rates for this FY and turns the preview off.  Every program recalculates.</span>
            </div>
          </Section>

        </>
      )}
    </div>
  );
}

// ─── Staff time survey (activity based) ────────────────────────────────────
// Staff count things (sessions set up, hires, registrations, weeks, meetings).
// The app multiplies each count by a time standard that is the same for everyone.
// Each person may also say how long one unit takes them; managers see the
// district average next to the standard and can adopt it.  Surveys save as their
// own records and change nothing on any program until a manager applies one.
const SURVEY_HOURS_DEFAULT=1900;   // 2,080 paid hours less holidays and leave
const SURVEY_WEEKS_PER_YEAR=48;
// mode: count = count × hours per unit · perweek = count × weeks × hours per unit
//       hpw = hours a week × weeks (no standard) · hours = hours entered directly · fixed = hours per program
const PROGRAM_DRIVERS=[
  {key:"sessions",   label:"Classes or sessions set up",          hint:"Each class, session or event built in SmartRec this year",            mode:"count",   std:1.5, unit:"hrs each"},
  {key:"hires_new",  label:"New instructors or part time staff you hired", hint:"First time hires only: posting, screening, interview, paperwork, orientation", mode:"count", std:3, unit:"hrs each"},
  {key:"hires_return",label:"Returning staff or instructors you brought back", hint:"Rehire paperwork, availability, scheduling, check in", mode:"count", std:0.75, unit:"hrs each"},
  {key:"weeks",      label:"Weeks it ran",                        hint:"All sessions in this fiscal year added together",                     mode:"weeks"},
  {key:"onsite_hpw", label:"Your hours a week while it ran",      hint:"Supervision, visits, instructor and parent contact, problems",        mode:"hpw"},
  {key:"pt_supervised",label:"Part time staff supervised while it ran",hint:"Headcount; charged per person per week",                       mode:"perweek", std:0.5, unit:"hrs per person per week"},
  {key:"enrollment", label:"Participants enrolled",               hint:"Prefilled from the program record; change if wrong",                   mode:"count",   std:0.05,unit:"hrs each (3 min)"},
  {key:"marketing",  label:"Flyers, posts, emails created",       hint:"Pieces you made or had made for this program",                        mode:"count",   std:1,   unit:"hrs each"},
  {key:"purchases",  label:"Purchase orders, invoices, contracts", hint:"Each one you prepared or approved",                                   mode:"count",   std:0.5, unit:"hrs each"},
  {key:"bookings",   label:"Facility bookings or setups arranged", hint:"Rooms, fields, pool time, setups",                                    mode:"count",   std:0.5, unit:"hrs each"},
  {key:"vendors",    label:"Vendors, sponsors or partners coordinated", hint:"Each outside party you worked with",                            mode:"count",   std:1.5, unit:"hrs each"},
  {key:"volunteers", label:"Volunteers coordinated",              hint:"Headcount",                                                           mode:"count",   std:0.5, unit:"hrs each"},
  {key:"extra_hours",label:"Other hours on this program",         hint:"Anything the counts above miss; say what in the notes",               mode:"hours"},
];
const PROGRAM_FIXED={key:"program_fixed",label:"Evaluation, report and budget line per program",std:3};
const BUCKET_DRIVERS=[
  {key:"meetings_hpw",     label:"Staff and department meetings",       hint:"Hours a week, across the year",                              mode:"hpw"},
  {key:"admin_hpw",        label:"Email and general administration",    hint:"Hours a week not tied to one program",                       mode:"hpw"},
  {key:"customer_hpw",     label:"Customer calls, emails, refunds and complaints", hint:"Hours a week not tied to one program",          mode:"hpw"},
  {key:"district_events",  label:"District wide events worked",         hint:"BG Days, holiday events, another area's event",              mode:"count", std:10,  unit:"hrs each"},
  {key:"brochure_cycles",  label:"Seasonal brochures you worked on",    hint:"Each seasonal brochure you wrote, edited or proofed listings for", mode:"count", std:12, unit:"hrs each"},
  {key:"board_reports",    label:"Op report sections, board memos, committee write ups", hint:"Each one you wrote",                     mode:"count", std:2,   unit:"hrs each"},
  {key:"pt_hiring_general",label:"Part time staff hired outside a program", hint:"Seasonal pools of staff, general hires",                mode:"count", std:3,   unit:"hrs each"},
  {key:"training_days",    label:"Training, conference and certification days", hint:"IPRA, IAPD, CPR, safety",                           mode:"count", std:8,   unit:"hrs each"},
  {key:"community_meetings",label:"Community, partner and committee meetings", hint:"Schools, the Village, associations, advisory groups", mode:"count", std:1.5, unit:"hrs each"},
  {key:"other_hours",      label:"Other",                               hint:"Hours per year; say what in the notes",                      mode:"hours"},
];
const ALL_DRIVERS=[...PROGRAM_DRIVERS.filter(d=>d.std!=null),PROGRAM_FIXED,...BUCKET_DRIVERS.filter(d=>d.std!=null)];
let _timeStandards={};   // key → hours, loaded from time_standards; falls back to the defaults above
function stdHours(key){
  const v=_timeStandards[key]; if(v!=null&&!isNaN(parseFloat(v))) return parseFloat(v);
  const d=ALL_DRIVERS.find(x=>x.key===key); return d?d.std:0;
}
// Hours for one driver given its count, the weeks (for per week drivers) and the estimates a person gave
function driverHours(d,counts,estimates){
  const n=parseFloat(counts?.[d.key])||0;
  const per=estimates&&estimates[d.key]!==""&&estimates[d.key]!=null&&!isNaN(parseFloat(estimates[d.key]))?parseFloat(estimates[d.key]):stdHours(d.key);
  if(d.mode==="count") return n*per;
  if(d.mode==="perweek") return n*(parseFloat(counts?.weeks)||0)*per;
  if(d.mode==="hpw") return n*(d.key==="onsite_hpw"?(parseFloat(counts?.weeks)||0):SURVEY_WEEKS_PER_YEAR);
  if(d.mode==="hours") return n;
  return 0;
}
function programHours(counts,estimates){
  const any=PROGRAM_DRIVERS.some(d=>(parseFloat(counts?.[d.key])||0)>0);
  if(!any) return 0;
  const est=estimates||{};
  const fixedPer=est[PROGRAM_FIXED.key]!=null&&est[PROGRAM_FIXED.key]!==""?parseFloat(est[PROGRAM_FIXED.key]):stdHours(PROGRAM_FIXED.key);
  return PROGRAM_DRIVERS.reduce((s,d)=>s+driverHours(d,counts,est),0)+fixedPer;
}
function bucketHoursAll(buckets,estimates){
  return BUCKET_DRIVERS.reduce((s,d)=>s+driverHours(d,buckets,estimates||{}),0);
}
function surveyPrograms(programs,name,fy){
  const k=staffKey(name);
  return programs
    .filter(p=>!p.is_archived&&!p.is_deleted&&String(p.year||"")===String(fy||""))
    .filter(p=>staffKey(p.staff_name)===k||staffKey(p.co_staff_name)===k)
    .map(p=>({program_id:p.id,program_name:p.name,season:p.season||"",area:p.area||"",is_umbrella:!!p.is_umbrella,
      program_type:p.ant_program_type||p.act_program_type||"",
      prefill:{enrollment:withUmbrellaActuals(p).act_enrollment||p.ant_enrollment||0,sessions:p.is_umbrella&&Array.isArray(p.sub_programs)&&p.sub_programs.length?p.sub_programs.length:1},
      role:staffKey(p.staff_name)===k?"primary":"co",
      current_pct:(()=>{const w=programWorkload(p);return staffKey(p.staff_name)===k?w.primary:w.co;})()}))
    .sort((a,b)=>a.program_name.localeCompare(b.program_name));
}

const SURVEY_INPUT_CLS="text-sm rounded border border-slate-200 px-2 py-1 text-right focus:outline-none focus:ring-1 focus:ring-blue-300";
const surveyStdText=d=>d.mode==="hpw"?"hrs a week":d.mode==="hours"?"hours":d.mode==="weeks"?"weeks":`${stdHours(d.key)} ${d.unit}`;
// One driver row: count box, district standard, optional own time per one, hours.
// Defined at module level on purpose: a component declared inside its parent is
// rebuilt on every keystroke, which drops focus after one digit.
function SurveyDriverRow({d,value,onChange,estValue,onEst,hoursOut,disabled}){
  const cls=SURVEY_INPUT_CLS;
  return (
    <div className="flex items-center gap-2 py-1.5 border-t border-slate-50 flex-wrap">
      <div className="flex-1 min-w-[220px]">
        <div className="text-sm text-slate-800">{d.label}</div>
        <div className="text-xs text-slate-500">{d.hint}</div>
      </div>
      <input type="number" min={0} step={d.mode==="hpw"?"0.5":"1"} disabled={disabled} value={value??""} placeholder="0" onChange={e=>onChange(e.target.value)} className={cls+" w-20"}/>
      <span className="text-xs text-slate-500 w-32">{surveyStdText(d)}</span>
      {d.std!=null?(
        <span className="w-28" title="Optional.  If one of these takes you more or less time than the district standard, type your own hours per one here.  Blank means the standard is used.">
          <input type="number" min={0} step="0.25" disabled={disabled} value={estValue??""} placeholder={`std ${stdHours(d.key)}`} onChange={e=>onEst(e.target.value)} className={cls+" w-24"} style={{borderStyle:"dashed"}}/>
        </span>
      ):<span className="w-28"/>}
      <span className="font-mono text-sm w-16 text-right" style={{color:"#007A99"}}>{hoursOut!=null?Math.round(hoursOut).toLocaleString():""}</span>
    </div>
  );
}

function TimeSurveyTab({db,programs=[],staffName="",isManager=false,onApplied}){
  const latestFY=useMemo(()=>{
    const yrs=[...new Set(programs.filter(p=>!p.is_archived&&!p.is_deleted).map(p=>String(p.year||"")).filter(Boolean))].sort();
    return yrs[yrs.length-1]||YEARS[2];
  },[programs]);
  const [fy,setFy]=useState("");
  const [surveys,setSurveys]=useState([]);
  const [loaded,setLoaded]=useState(false);
  const [who,setWho]=useState("");
  const [draft,setDraft]=useState(null);
  const [openProg,setOpenProg]=useState(null);   // program id whose counts are expanded
  const [saving,setSaving]=useState(false);
  const [msg,setMsg]=useState("");
  const [applyPreview,setApplyPreview]=useState(null);
  const [mgrView,setMgrView]=useState("people");  // people | standards | types
  const [stdEdits,setStdEdits]=useState({});
  const [stdTick,setStdTick]=useState(0);
  const effFY=fy||latestFY;
  const flash=t=>{setMsg(t);setTimeout(()=>setMsg(""),4000);};
  const [surveyOpenFY,setSurveyOpenFY]=useState(!!_fyConfig[effFY]?.survey_open);
  useEffect(()=>{setSurveyOpenFY(!!_fyConfig[effFY]?.survey_open);},[effFY]);
  async function toggleSurveyOpen(open){
    const {error}=await db.from("fy_config").upsert({fiscal_year:effFY,survey_open:open},{onConflict:"fiscal_year"});
    if(error){flash("Could not change: "+error.message);return;}
    _fyConfig[effFY]={...(_fyConfig[effFY]||{fiscal_year:effFY}),survey_open:open};
    setSurveyOpenFY(open); flash(open?"Survey opened to staff":"Survey closed to staff");
    if(onApplied) onApplied();
  }

  async function load(){
    const [{data},{data:ts}]=await Promise.all([
      db.from("staff_time_surveys").select("*").order("updated_at",{ascending:false}),
      db.from("time_standards").select("*"),
    ]);
    setSurveys(data||[]);
    if(ts){_timeStandards={};ts.forEach(r=>{_timeStandards[r.key]=parseFloat(r.hours);});setStdTick(t=>t+1);}
    setLoaded(true);
  }
  useEffect(()=>{load();},[]);
  useEffect(()=>{ if(!who&&staffName) setWho(staffName); },[staffName]);

  const people=useMemo(()=>{
    const m={};
    programs.filter(p=>!p.is_archived&&!p.is_deleted&&String(p.year||"")===String(effFY)).forEach(p=>{
      [p.staff_name,p.co_staff_name].forEach(n=>{const k=staffKey(n); if(k&&!m[k]) m[k]=n;});
    });
    surveys.filter(s=>s.fiscal_year===effFY).forEach(s=>{const k=staffKey(s.staff_name); if(k&&!m[k]) m[k]=s.staff_name;});
    return Object.values(m).sort((a,b)=>a.localeCompare(b));
  },[programs,surveys,effFY]);

  const mySurvey=surveys.find(s=>staffKey(s.staff_name)===staffKey(who)&&s.fiscal_year===effFY)||null;
  const priorSurvey=useMemo(()=>{
    const i=YEARS.indexOf(effFY); const prior=i>0?YEARS[i-1]:null;
    return prior?surveys.find(s=>staffKey(s.staff_name)===staffKey(who)&&s.fiscal_year===prior)||null:null;
  },[surveys,who,effFY]);
  const progList=useMemo(()=>surveyPrograms(programs,who,effFY),[programs,who,effFY]);

  function draftFrom(sv){
    const alloc={};
    (sv?.allocations||[]).forEach(a=>{alloc[a.program_id]={...(a.counts||{})};});
    // prefill enrollment and sessions for programs with nothing entered yet
    progList.forEach(p=>{ if(!alloc[p.program_id]) alloc[p.program_id]={enrollment:p.prefill.enrollment||"",sessions:p.prefill.sessions||""}; });
    const buckets={}; BUCKET_DRIVERS.forEach(b=>{buckets[b.key]=sv?.buckets?.[b.key]??"";});
    const estimates={}; ALL_DRIVERS.forEach(d=>{estimates[d.key]=sv?.estimates?.[d.key]??"";});
    return {allocations:alloc,buckets,estimates,hours_per_year:sv?.hours_per_year||SURVEY_HOURS_DEFAULT,other_label:sv?.other_label||"",notes:sv?.notes||"",status:sv?.status||"draft"};
  }
  useEffect(()=>{ if(!who) return; setDraft(draftFrom(mySurvey)); setApplyPreview(null); setOpenProg(null); },[who,effFY,mySurvey?.id,mySurvey?.updated_at,progList.length]);

  function startFromPrior(){
    if(!priorSurvey) return;
    const d=draftFrom(priorSurvey); d.status="draft";
    const byName={}; (priorSurvey.allocations||[]).forEach(a=>{byName[(a.program_name||"").toLowerCase().trim()]=a;});
    const alloc={};
    progList.forEach(p=>{const a=byName[p.program_name.toLowerCase().trim()]; alloc[p.program_id]=a?{...(a.counts||{})}:{enrollment:p.prefill.enrollment||"",sessions:p.prefill.sessions||""};});
    d.allocations=alloc; setDraft(d); flash("Copied from last year; check every line");
  }

  const num=v=>parseFloat(v)||0;
  const hoursYear=draft?num(draft.hours_per_year)||SURVEY_HOURS_DEFAULT:SURVEY_HOURS_DEFAULT;
  const progHoursTotal=draft?progList.reduce((s,p)=>s+programHours(draft.allocations[p.program_id],draft.estimates),0):0;
  const bucketTotal=draft?bucketHoursAll(draft.buckets,draft.estimates):0;
  const totalHours=progHoursTotal+bucketTotal;
  const coverage=hoursYear>0?totalHours/hoursYear:0;
  const withinRange=coverage>=0.95&&coverage<=1.05;
  const canEdit=isManager||staffKey(who)===staffKey(staffName);
  const isApplied=draft?.status==="applied";
  const pctOf=h=>hoursYear>0?h/hoursYear*100:0;
  const estGiven=draft?ALL_DRIVERS.filter(d=>draft.estimates[d.key]!==""&&draft.estimates[d.key]!=null).length:0;

  const touch=d=>({...d,status:d.status==="applied"?"draft":d.status});
  function setCount(id,key,v){setDraft(d=>touch({...d,allocations:{...d.allocations,[id]:{...(d.allocations[id]||{}),[key]:v}}}));}
  function setBucket(k,v){setDraft(d=>touch({...d,buckets:{...d.buckets,[k]:v}}));}
  function setEst(k,v){setDraft(d=>touch({...d,estimates:{...d.estimates,[k]:v}}));}
  function setField(k,v){setDraft(d=>touch({...d,[k]:v}));}

  async function save(status){
    if(!draft||!who) return;
    if(status==="submitted"&&!withinRange){flash("Hours need to land within 5% of your working year before you submit");return;}
    setSaving(true);
    const estimates={}; ALL_DRIVERS.forEach(d=>{const v=draft.estimates[d.key]; if(v!==""&&v!=null&&!isNaN(parseFloat(v))) estimates[d.key]=parseFloat(v);});
    const payload={
      staff_name:mySurvey?.staff_name||who,fiscal_year:effFY,status,
      hours_per_year:hoursYear,
      allocations:progList.map(p=>{
        const counts={}; PROGRAM_DRIVERS.forEach(d=>{const v=draft.allocations[p.program_id]?.[d.key]; if(v!==""&&v!=null) counts[d.key]=num(v);});
        const h=programHours(counts,estimates);
        return {program_id:p.program_id,program_name:p.program_name,season:p.season,role:p.role,program_type:p.program_type,counts,hours:Math.round(h*10)/10,pct:Math.round(pctOf(h)*100)/100};
      }).filter(a=>a.hours>0),
      buckets:Object.fromEntries(BUCKET_DRIVERS.map(b=>[b.key,num(draft.buckets[b.key])])),
      estimates,
      other_label:draft.other_label||"",notes:draft.notes||"",
      submitted_at:status==="submitted"?new Date().toISOString():(mySurvey?.submitted_at||null),
      updated_at:new Date().toISOString(),
    };
    const {error}=await db.from("staff_time_surveys").upsert(payload,{onConflict:"staff_name,fiscal_year"});
    setSaving(false);
    if(error){flash("Save failed: "+error.message);return;}
    flash(status==="submitted"?"Survey submitted":"Draft saved");
    await load();
  }

  // ── Manager: apply ──  Program % = program hours ÷ total hours entered
  function buildApplyPreview(){
    if(!mySurvey) return;
    const total=(mySurvey.allocations||[]).reduce((s,a)=>s+num(a.hours),0)+bucketHoursAll(mySurvey.buckets||{},mySurvey.estimates||{});
    if(total<=0) return;
    const changes=[]; const k=staffKey(mySurvey.staff_name);
    (mySurvey.allocations||[]).forEach(a=>{
      const p=programs.find(x=>x.id===a.program_id); if(!p) return;
      const pct=Math.round(num(a.hours)/total*100*100)/100;
      const w=programWorkload(p); const isPrimary=staffKey(p.staff_name)===k;
      const newTotal=isPrimary?pct+w.co:w.primary+pct;
      changes.push({program:p,name:p.name,season:p.season,role:isPrimary?"primary":"co",hours:num(a.hours),from:isPrimary?w.primary:w.co,to:pct,newTotal:Math.round(newTotal*100)/100,newCo:isPrimary?null:pct});
    });
    progList.filter(pl=>!(mySurvey.allocations||[]).find(a=>a.program_id===pl.program_id)&&pl.current_pct>0).forEach(pl=>{
      const p=programs.find(x=>x.id===pl.program_id); if(!p) return;
      const w=programWorkload(p); const isPrimary=pl.role==="primary";
      changes.push({program:p,name:p.name,season:p.season,role:pl.role,hours:0,from:pl.current_pct,to:0,newTotal:isPrimary?w.co:w.primary,newCo:isPrimary?null:0});
    });
    const progShare=(mySurvey.allocations||[]).reduce((s,a)=>s+num(a.hours),0)/total*100;
    setApplyPreview({changes,share:Math.round(progShare*10)/10,total});
  }
  async function applySurvey(){
    if(!applyPreview||!mySurvey) return;
    setSaving(true); let failed=0;
    for(const c of applyPreview.changes){
      const patch={ant_custom_workload:c.newTotal,act_custom_workload:c.newTotal};
      if(c.newCo!=null) patch.co_staff_workload_pct=c.newCo;
      const {error}=await db.from("programs").update(patch).eq("id",c.program.id);
      if(error) failed++;
    }
    await db.from("staff_costs").upsert({staff_name:mySurvey.staff_name,program_share_pct:Math.max(0,applyPreview.share),updated_by:staffName,updated_at:new Date().toISOString()},{onConflict:"staff_name"});
    await db.from("staff_time_surveys").update({status:"applied",applied_at:new Date().toISOString(),applied_by:staffName}).eq("id",mySurvey.id);
    setSaving(false);
    flash(failed?`Applied with ${failed} error(s)`:`Applied to ${applyPreview.changes.length} program(s)`);
    setApplyPreview(null); await load(); if(onApplied) onApplied();
  }

  // ── Manager: district averages per standard (weighted by how many units each person handles) ──
  const districtAvg=useMemo(()=>{
    const done=surveys.filter(s=>s.fiscal_year===effFY&&s.status!=="draft");
    const out={};
    ALL_DRIVERS.forEach(d=>{
      let wsum=0,w=0,n=0;
      done.forEach(s=>{
        const est=s.estimates?.[d.key]; if(est==null||est==="") return;
        let units=0;
        if(d.key===PROGRAM_FIXED.key) units=(s.allocations||[]).length;
        else if(PROGRAM_DRIVERS.find(x=>x.key===d.key)) units=(s.allocations||[]).reduce((t,a)=>t+(d.mode==="perweek"?(num(a.counts?.[d.key])*num(a.counts?.weeks)):num(a.counts?.[d.key])),0);
        else units=num(s.buckets?.[d.key]);
        if(units<=0) units=1;
        wsum+=parseFloat(est)*units; w+=units; n++;
      });
      out[d.key]={avg:w>0?wsum/w:null,n};
    });
    return out;
  },[surveys,effFY,stdTick]);
  async function saveStandard(key,hours,note){
    const {error}=await db.from("time_standards").upsert({key,hours,note:note||"",updated_by:staffName,updated_at:new Date().toISOString()},{onConflict:"key"});
    if(error){flash("Save failed: "+error.message);return;}
    _timeStandards[key]=hours; setStdTick(t=>t+1); setStdEdits(e=>{const n={...e};delete n[key];return n;});
    flash("Standard saved");
  }

  // ── Manager: average hours by program type across submitted surveys ──
  const typeAverages=useMemo(()=>{
    const done=surveys.filter(s=>s.fiscal_year===effFY&&s.status!=="draft");
    const m={};
    done.forEach(s=>(s.allocations||[]).forEach(a=>{
      const t=a.program_type||"(none)"; if(!m[t]) m[t]={hours:[],pcts:[]};
      m[t].hours.push(num(a.hours)); m[t].pcts.push(num(a.hours)/(num(s.hours_per_year)||SURVEY_HOURS_DEFAULT)*100);
    }));
    return Object.entries(m).map(([t,v])=>({type:t,n:v.hours.length,avgHours:v.hours.reduce((a,b)=>a+b,0)/v.hours.length,avgPct:v.pcts.reduce((a,b)=>a+b,0)/v.pcts.length,
      preset:(PROGRAM_TYPES.find(x=>x.label===t)?.pct||0)*100})).sort((a,b)=>b.avgPct-a.avgPct);
  },[surveys,effFY]);

  const statusChip=s=>{
    const c=s==="applied"?["#EEF5E0","#4A6B00","Applied"]:s==="submitted"?["#E6F6FB","#007A99","Submitted"]:["#F5F3EE","#8A7A6A","Draft"];
    return <span className="text-xs font-bold px-2 py-0.5 rounded" style={{background:c[0],color:c[1]}}>{c[2]}</span>;
  };
  const inputCls=SURVEY_INPUT_CLS;
  const hrs=h=>Math.round(h).toLocaleString();

  if(!loaded||!draft) return <div className="p-6 text-sm text-slate-500">Loading…</div>;

  return (
    <div className="p-5 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest" style={{color:"#5C462B"}}>Staff Time Survey · FY {effFY}</div>
          <div className="text-xs mt-0.5 max-w-3xl" style={{color:"#8A7A6A"}}>
            Count things; the app does the hours.  Open each program and enter how many sessions you set up, people you hired, weeks it ran and so on.  Each count is multiplied by a district time standard, the same for everyone, shown in grey.  The dashed "your time per one" box is optional: leave it blank unless one of those things takes you clearly more or less time than the standard, and then type your own hours per one.  Then fill in the work that is not tied to one program.  The total needs to land within 5% of your working year.  Nothing changes on any program until a manager applies the survey.
          </div>
        </div>
        <div className="flex items-center gap-2">
          {msg&&<span className="text-xs font-bold px-2 py-1 rounded" style={{background:"#EEF5E0",color:"#4A6B00"}}>{msg}</span>}
          <select value={effFY} onChange={e=>setFy(e.target.value)} className="text-xs rounded border border-slate-200 px-2 py-1.5 bg-white" style={{color:"#5C462B"}}>
            {YEARS.map(y=><option key={y} value={y}>FY {y}</option>)}
          </select>
          {isManager&&(
            <select value={who} onChange={e=>setWho(e.target.value)} className="text-xs rounded border border-slate-200 px-2 py-1.5 bg-white" style={{color:"#5C462B"}}>
              {!people.find(n=>staffKey(n)===staffKey(who))&&who&&<option value={who}>{who}</option>}
              {people.map(n=>{const sv=surveys.find(s=>staffKey(s.staff_name)===staffKey(n)&&s.fiscal_year===effFY);return <option key={n} value={n}>{n}{sv?` · ${sv.status}`:""}</option>;})}
            </select>
          )}
        </div>
      </div>

      {isManager&&(
        <div className="rounded border border-slate-200 bg-white">
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2" style={{background:"#F8F6F2"}}>
            <div className="flex items-center gap-1">
              {[["people",`${people.length} staff`],["standards","Time standards"],["types","Averages by program type"]].map(([k,l])=>(
                <button key={k} onClick={()=>setMgrView(k)} className="text-xs font-bold px-2.5 py-1 rounded" style={{background:mgrView===k?"#5C462B":"transparent",color:mgrView===k?"#fff":"#5C462B",border:"none",cursor:"pointer"}}>{l}</button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer" style={{color:surveyOpenFY?"#4A6B00":"#5C462B"}}>
              <input type="checkbox" checked={surveyOpenFY} onChange={e=>toggleSurveyOpen(e.target.checked)}/>
              {surveyOpenFY?"Open to staff — they see this tab":"Closed — staff do not see this tab yet"}
            </label>
          </div>
          {mgrView==="people"&&(
            <div className="flex flex-wrap gap-2 p-3">
              {people.map(n=>{
                const sv=surveys.find(s=>staffKey(s.staff_name)===staffKey(n)&&s.fiscal_year===effFY);
                const active=staffKey(n)===staffKey(who);
                const nEst=sv?Object.keys(sv.estimates||{}).length:0;
                return (
                  <button key={n} onClick={()=>setWho(n)} className="text-xs px-2.5 py-1.5 rounded flex items-center gap-2" style={{background:active?"#E6F6FB":"#fff",border:`1px solid ${active?"#00A9CE":"rgba(92,70,43,0.2)"}`,color:"#3d2b1a"}}>
                    <span className="font-semibold">{n}</span>{sv?statusChip(sv.status):<span className="text-xs" style={{color:"#A09080"}}>not started</span>}
                    {sv&&sv.status!=="draft"&&nEst===0&&<span title="Gave no estimates of their own; all standards accepted as is" style={{color:"#8A5E00"}}>no estimates</span>}
                  </button>
                );
              })}
            </div>
          )}
          {mgrView==="standards"&&(
            <div className="p-3 overflow-x-auto">
              <div className="text-xs text-slate-600 mb-2">Standards are the same for everyone.  The district average is each person's own estimate weighted by how many of that thing they handle, from submitted surveys this year.  Nothing changes unless you adopt.</div>
              <table className="w-full text-xs">
                <thead><tr className="text-slate-500 uppercase tracking-wider"><th className="px-2 py-1 text-left">Activity</th><th className="px-2 py-1 text-right">Standard (hrs)</th><th className="px-2 py-1 text-right">District average</th><th className="px-2 py-1 text-right">Estimates</th><th className="px-2 py-1 text-right">Set standard</th><th className="px-2 py-1"></th></tr></thead>
                <tbody>
                  {ALL_DRIVERS.map(d=>{
                    const da=districtAvg[d.key]||{}; const editing=stdEdits[d.key];
                    return (
                      <tr key={d.key} className="border-t border-slate-100">
                        <td className="px-2 py-1.5 text-slate-800">{d.label}<div className="text-slate-400">{d.unit||"hrs each"}</div></td>
                        <td className="px-2 py-1.5 text-right font-mono font-bold">{stdHours(d.key)}</td>
                        <td className="px-2 py-1.5 text-right font-mono" style={{color:da.avg!=null?"#007A99":"#A09080"}}>{da.avg!=null?da.avg.toFixed(2):"—"}</td>
                        <td className="px-2 py-1.5 text-right text-slate-500">{da.n||0}</td>
                        <td className="px-2 py-1.5 text-right"><input type="number" min={0} step="0.25" value={editing??""} placeholder={String(stdHours(d.key))} onChange={e=>setStdEdits(s=>({...s,[d.key]:e.target.value}))} className={inputCls+" w-20"}/></td>
                        <td className="px-2 py-1.5">
                          <div className="flex gap-1">
                            {editing!=null&&editing!==""&&<button onClick={()=>saveStandard(d.key,parseFloat(editing),"set by manager")} className="text-xs font-bold px-2 py-1" style={{background:"#84BD00",color:"#fff",borderRadius:"2px",border:"none"}}>Save</button>}
                            {da.avg!=null&&Math.abs(da.avg-stdHours(d.key))>0.001&&<button onClick={()=>saveStandard(d.key,Math.round(da.avg*100)/100,`district average FY ${effFY}, ${da.n} estimates`)} className="text-xs font-bold px-2 py-1" style={{background:"#fff",color:"#007A99",borderRadius:"2px",border:"1px solid rgba(0,169,206,0.4)"}}>Adopt average</button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {mgrView==="types"&&(
            <div className="p-3 overflow-x-auto">
              <div className="text-xs text-slate-600 mb-2">Average hours and share of a year per program, by program type, across every program in a submitted survey this year.  Compare with the preset the app uses today.  Presets do not change from here.</div>
              {typeAverages.length===0?<div className="text-xs text-slate-500">No submitted surveys yet for FY {effFY}.</div>:(
                <table className="w-full text-xs">
                  <thead><tr className="text-slate-500 uppercase tracking-wider"><th className="px-2 py-1 text-left">Program type</th><th className="px-2 py-1 text-right">Programs surveyed</th><th className="px-2 py-1 text-right">Avg hours</th><th className="px-2 py-1 text-right">Avg % of year</th><th className="px-2 py-1 text-right">Preset today</th></tr></thead>
                  <tbody>
                    {typeAverages.map(t=>(
                      <tr key={t.type} className="border-t border-slate-100">
                        <td className="px-2 py-1.5 text-slate-800">{t.type}</td>
                        <td className="px-2 py-1.5 text-right">{t.n}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{hrs(t.avgHours)}</td>
                        <td className="px-2 py-1.5 text-right font-mono font-bold" style={{color:"#007A99"}}>{t.avgPct.toFixed(1)}%</td>
                        <td className="px-2 py-1.5 text-right font-mono text-slate-500">{t.preset?t.preset.toFixed(1)+"%":"—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}

      <div className="rounded border border-slate-200 bg-white">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3" style={{background:"#F8F6F2"}}>
          <div>
            <div className="text-sm font-bold text-slate-800">{who}</div>
            <div className="text-xs" style={{color:"#8A7A6A"}}>{mySurvey?`Last saved ${new Date(mySurvey.updated_at).toLocaleString()}${mySurvey.applied_at?` · applied ${new Date(mySurvey.applied_at).toLocaleDateString()} by ${mySurvey.applied_by}`:""}`:"Not started"}{estGiven>0?` · ${estGiven} of your own time estimates`:""}</div>
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            {canEdit&&priorSurvey&&!mySurvey&&<button onClick={startFromPrior} className="text-xs font-bold" style={{color:"#007A99",background:"none",border:"none",cursor:"pointer"}}>Start from last year's survey</button>}
            <label className="text-xs text-slate-700 flex items-center gap-2">Working hours in your year
              <input type="number" disabled={!canEdit} value={draft.hours_per_year} onChange={e=>setField("hours_per_year",e.target.value)} className={inputCls+" w-20"}/>
            </label>
            {statusChip(draft.status)}
            <div className="text-right">
              <div className="text-xs" style={{color:"#8A7A6A"}}>Hours accounted for</div>
              <div className="text-lg font-black" style={{color:withinRange?"#4A6B00":coverage>1.05?"#E35205":"#8A5E00"}}>{hrs(totalHours)} <span className="text-xs font-semibold">of {hrs(hoursYear)} ({(coverage*100).toFixed(0)}%)</span></div>
            </div>
          </div>
        </div>
        <div className="p-4 space-y-5">
          {/* Programs */}
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-slate-700 mb-2">Your programs · {hrs(progHoursTotal)} hours · {pctOf(progHoursTotal).toFixed(1)}% of your year</div>
            {progList.length===0&&<div className="text-sm text-slate-500">No programs are assigned to {who} for FY {effFY}.  Programs are matched by the Staff and Co-staff names on each program record.</div>}
            <div className="divide-y divide-slate-100 rounded border border-slate-100">
              {progList.map(p=>{
                const counts=draft.allocations[p.program_id]||{}; const h=programHours(counts,draft.estimates); const open=openProg===p.program_id;
                const filled=PROGRAM_DRIVERS.filter(d=>(parseFloat(counts[d.key])||0)>0).length;
                return (
                  <div key={p.program_id}>
                    <button type="button" onClick={()=>setOpenProg(open?null:p.program_id)} className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-gray-50" style={{background:open?"#F2F9FB":"transparent",border:"none",cursor:"pointer"}}>
                      <span style={{color:"#00A9CE",fontSize:"10px"}}>{open?"▼":"▶"}</span>
                      <span className="font-semibold text-sm text-slate-800 flex-1">{p.program_name}<span className="font-normal text-slate-400"> · {p.season}{p.is_umbrella?" · umbrella":""} · {p.role==="primary"?"Lead":"Co-staff"}</span></span>
                      <span className="text-xs text-slate-500">{filled} of {PROGRAM_DRIVERS.length} entered</span>
                      <span className="font-mono text-sm font-bold w-20 text-right text-slate-800">{hrs(h)} hrs</span>
                      <span className="font-mono text-sm w-16 text-right" style={{color:"#007A99"}}>{pctOf(h).toFixed(1)}%</span>
                      <span className="font-mono text-xs w-20 text-right text-slate-400" title="On the program record today">now {p.current_pct.toFixed(1)}%</span>
                    </button>
                    {open&&(
                      <div className="px-4 pb-3" style={{background:"#FBFDFE"}}>
                        <div className="flex items-center gap-2 text-xs text-slate-500 pt-2 pb-1 flex-wrap"><span className="flex-1 min-w-[220px]">How many this year</span><span className="w-20 text-right">count</span><span className="w-32">district standard</span><span className="w-28" title="Optional.  Only fill this in if one of these takes you more or less time than the standard.">your time per one</span><span className="w-16 text-right">hours</span></div>
                        {PROGRAM_DRIVERS.map(d=>(
                          <SurveyDriverRow key={d.key} d={d} disabled={!canEdit} value={counts[d.key]} onChange={v=>setCount(p.program_id,d.key,v)} estValue={draft.estimates[d.key]} onEst={v=>setEst(d.key,v)} hoursOut={d.mode==="weeks"?null:driverHours(d,counts,draft.estimates)}/>
                        ))}
                        <div className="flex items-center gap-2 py-1.5 border-t border-slate-50 text-xs text-slate-600"><span className="flex-1">{PROGRAM_FIXED.label}</span><span className="w-32">{stdHours(PROGRAM_FIXED.key)} hrs</span><span className="w-28"><input type="number" min={0} step="0.5" disabled={!canEdit} value={draft.estimates[PROGRAM_FIXED.key]??""} placeholder={`std ${stdHours(PROGRAM_FIXED.key)}`} onChange={e=>setEst(PROGRAM_FIXED.key,e.target.value)} className={inputCls+" w-24"} style={{borderStyle:"dashed"}}/></span><span className="font-mono w-16 text-right" style={{color:"#007A99"}}>{h>0?hrs(draft.estimates[PROGRAM_FIXED.key]!==""&&draft.estimates[PROGRAM_FIXED.key]!=null?parseFloat(draft.estimates[PROGRAM_FIXED.key]):stdHours(PROGRAM_FIXED.key)):""}</span></div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Buckets */}
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-slate-700 mb-2">Work not tied to one program · {hrs(bucketTotal)} hours · {pctOf(bucketTotal).toFixed(1)}% of your year</div>
            <div className="rounded border border-slate-100 px-4 pb-2">
              <div className="flex items-center gap-2 text-xs text-slate-500 pt-2 pb-1 flex-wrap"><span className="flex-1 min-w-[220px]">How many this year</span><span className="w-20 text-right">count</span><span className="w-32">district standard</span><span className="w-28" title="Optional.  Only fill this in if one of these takes you more or less time than the standard.">your time per one</span><span className="w-16 text-right">hours</span></div>
              {BUCKET_DRIVERS.map(d=>(
                <SurveyDriverRow key={d.key} d={d} disabled={!canEdit} value={draft.buckets[d.key]} onChange={v=>setBucket(d.key,v)} estValue={draft.estimates[d.key]} onEst={v=>setEst(d.key,v)} hoursOut={driverHours(d,draft.buckets,draft.estimates)}/>
              ))}
              <input disabled={!canEdit} value={draft.other_label} onChange={e=>setField("other_label",e.target.value)} placeholder="What is the other work?" className="mt-1 w-full text-sm rounded border border-slate-200 px-2 py-1"/>
            </div>
            <div className="text-xs mt-2 text-slate-500">Leave and holidays are already out of the working year, so do not list them.</div>
          </div>

          <label className="block text-xs text-slate-700">Notes for your supervisor
            <textarea disabled={!canEdit} value={draft.notes} onChange={e=>setField("notes",e.target.value)} rows={2} className="mt-1 w-full text-sm rounded border border-slate-200 px-2 py-1.5" placeholder="What changed this year, programs you share, seasons that are unusually heavy, what the other hours are"/>
          </label>
          {!withinRange&&<div className="text-xs font-semibold" style={{color:coverage>1.05?"#E35205":"#8A5E00"}}>{coverage>1.05?`${hrs(totalHours-hoursYear)} hours over your working year`:`${hrs(hoursYear-totalHours)} hours still to account for`}</div>}
          {canEdit&&(
            <div className="flex items-center gap-2 flex-wrap">
              <button onClick={()=>save("draft")} disabled={saving} className="text-xs font-bold px-3 py-1.5 disabled:opacity-50" style={{background:"#fff",color:"#5C462B",borderRadius:"2px",border:"1px solid rgba(92,70,43,0.3)"}}>Save draft</button>
              <button onClick={()=>save("submitted")} disabled={saving||!withinRange} className="text-xs font-bold px-3 py-1.5 disabled:opacity-50" style={{background:"#84BD00",color:"#fff",borderRadius:"2px",border:"none"}}>Submit to supervisor</button>
              {isApplied&&<span className="text-xs" style={{color:"#4A6B00"}}>Applied to programs.  Editing starts a new draft; it changes nothing until applied again.</span>}
            </div>
          )}
        </div>
      </div>

      {isManager&&mySurvey&&mySurvey.status!=="draft"&&(
        <div className="rounded border bg-white" style={{borderColor:"rgba(0,169,206,0.4)"}}>
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2" style={{background:"#E6F6FB"}}>
            <div>
              <div className="text-xs font-bold uppercase tracking-widest" style={{color:"#007A99"}}>Apply to programs (manager)</div>
              <div className="text-xs" style={{color:"#5C462B"}}>Each program's share of {mySurvey.staff_name}'s hours becomes its custom workload percentage, and their program share in Formula Config is set to match.  Optional.  The survey stays on file as entered.</div>
            </div>
            {!applyPreview&&<button onClick={buildApplyPreview} className="text-xs font-bold px-3 py-1.5 rounded text-white" style={{background:"#00A9CE",border:"none"}}>Preview changes</button>}
          </div>
          {applyPreview&&(
            <div className="p-4 space-y-3">
              <div className="text-xs text-slate-600">{hrs(applyPreview.total)} hours accounted for; {applyPreview.share.toFixed(1)}% of them on programs.</div>
              <table className="w-full text-xs">
                <thead><tr className="text-slate-500 uppercase tracking-wider"><th className="px-2 py-1 text-left">Program</th><th className="px-2 py-1 text-left">Role</th><th className="px-2 py-1 text-right">Hours</th><th className="px-2 py-1 text-right">Now</th><th className="px-2 py-1 text-right">Survey</th><th className="px-2 py-1 text-right">Program total after</th></tr></thead>
                <tbody>
                  {applyPreview.changes.map((c,i)=>(
                    <tr key={i} className="border-t border-slate-100">
                      <td className="px-2 py-1 font-semibold text-slate-800">{c.name}<span className="text-slate-400 font-normal"> · {c.season}</span></td>
                      <td className="px-2 py-1 text-slate-600">{c.role==="primary"?"Lead":"Co-staff"}</td>
                      <td className="px-2 py-1 text-right font-mono">{hrs(c.hours)}</td>
                      <td className="px-2 py-1 text-right font-mono">{c.from.toFixed(1)}%</td>
                      <td className="px-2 py-1 text-right font-mono font-bold" style={{color:c.to>c.from?"#E35205":c.to<c.from?"#4A6B00":"#3d2b1a"}}>{c.to.toFixed(1)}%</td>
                      <td className="px-2 py-1 text-right font-mono">{c.newTotal.toFixed(1)}%</td>
                    </tr>
                  ))}
                  {applyPreview.changes.length===0&&<tr><td colSpan={6} className="px-2 py-2 text-slate-500">No program percentages would change.</td></tr>}
                </tbody>
              </table>
              <div className="flex items-center gap-2 flex-wrap">
                <button onClick={applySurvey} disabled={saving} className="text-xs font-bold px-3 py-1.5 disabled:opacity-50" style={{background:"#E35205",color:"#fff",borderRadius:"2px",border:"none"}}>{saving?"Applying…":"Apply these changes"}</button>
                <button onClick={()=>setApplyPreview(null)} className="text-xs font-bold px-3 py-1.5" style={{background:"#fff",color:"#5C462B",borderRadius:"2px",border:"1px solid rgba(92,70,43,0.3)"}}>Cancel</button>
                <span className="text-xs" style={{color:"#8A7A6A"}}>Program total = this person's share plus any co-staff share already on the program.  Cost recovery on these programs will change.</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CapacityCalculator() {
  const [progType, setProgType] = useState("");
  const [sqft, setSqft]         = useState("");
  const [courts, setCourts]     = useState("");
  const [campers, setCampers]   = useState("");
  const [result, setResult]     = useState(null);
  const [instMethod, setInstMethod] = useState("sqft"); // "sqft" or "ratio"
  const [numInst, setNumInst]   = useState("");

  const INST_RATIOS = {
    contractual: {low:8,  high:20, note:"Contractual classes vary by activity. Martial arts/dance: 1:8–12. Enrichment: 1:10–15. Large lecture formats: 1:20+."},
    dropin:      {low:25, high:30, note:"Drop-in/open gym: 1 staff per 25–30 for safety monitoring. Self-directed programs may not require active instruction."},
    class:       {low:8,  high:15, note:"Instructional classes: 1:8 for hands-on skills (arts, martial arts), 1:15 for demonstration formats (NRPA Programming Standards)."},
    event:       {low:50, high:100,note:"Community events: 1 staff per 50–100 attendees for general crowd management. Add first aid and registration staff separately."},
    event_large: {low:75, high:150,note:"Large events: 1 general staff per 75–150 attendees. Supplement with volunteers. Security staffing is venue/permit dependent."},
    league:      {low:0,  high:0,  note:"Leagues use team rosters, not instructor ratios. Standard: 1 official per game, 1 site supervisor per venue."},
    camp:        {low:6,  high:10, note:"ACA ratios: ages 6–8 = 1:6, ages 9–14 = 1:8, ages 15+ = 1:10. Illinois DCFS may require stricter ratios."},
    fitness:     {low:10, high:15, note:"Group exercise: 1 instructor per 10–15 participants (ACSM). Lower end for HIIT/step, higher end for yoga/stretch."},
    production:  {low:8,  high:15, note:"Performing arts: 1 director per 8–15 performers in rehearsal. Add stage managers and tech staff separately."},
  };

  const CALC_TYPES = [
    {label:"Small Contractual / Contractual Class", key:"contractual"},
    {label:"Drop-In Program",                        key:"dropin"},
    {label:"Small Program (class-based)",            key:"class"},
    {label:"Large Program (class-based)",            key:"class"},
    {label:"Small Event",                            key:"event"},
    {label:"Large Event",                            key:"event_large"},
    {label:"League",                                 key:"league"},
    {label:"Camp",                                   key:"camp"},
    {label:"Fitness / Group Exercise",               key:"fitness"},
    {label:"Production / Major Program",             key:"production"},
  ];

  const selected = CALC_TYPES.find(t=>t.label===progType);

  function calculate() {
    if (!selected) return;
    const sf = parseFloat(sqft)||0;
    const ct = parseInt(courts)||0;
    const cp = parseInt(campers)||0;
    let res = null;

    switch(selected.key) {
      case "fitness": {
        // ACSM: 35–50 sq ft per participant for group exercise
        // Formula: (sq ft - 100 for instructor/equipment) / 40
        if (!sf) { setResult({error:"Enter room size in square feet."}); return; }
        const conservative = Math.floor((sf-100)/50);
        const standard     = Math.floor((sf-100)/40);
        const maximum      = Math.floor((sf-100)/35);
        res = {
          label:"Group Exercise / Fitness Class",
          conservative, standard, maximum,
          note:"Based on ACSM standard of 35–50 sq ft per participant. 100 sq ft deducted for instructor and equipment space. Yoga/Pilates: use conservative figure. HIIT/Step: use conservative or lower.",
          source:"American College of Sports Medicine (ACSM) Facility Guidelines; Health & Fitness Association standard"
        };
        break;
      }
      case "class": {
        // Instructional class: 20–25 sq ft per person for seated/craft, 35–40 for movement
        if (!sf) { setResult({error:"Enter room size in square feet."}); return; }
        const seated   = Math.floor(sf/20);
        const movement = Math.floor(sf/35);
        res = {
          label:"Instructional Class",
          seated, movement,
          note:"Seated/craft/art classes: ~20 sq ft per person. Movement-based classes (dance, martial arts, fitness): ~35 sq ft per person. Subtract ~10% for instructor space and walkways.",
          source:"NRPA Recreation Programming standards; ACSM Facility Guidelines"
        };
        break;
      }
      case "dropin": {
        if (!sf) { setResult({error:"Enter space size in square feet."}); return; }
        const capacity = Math.floor(sf/15);
        res = {
          label:"Drop-In / Open Access",
          single: capacity,
          note:"Drop-in programs can use a denser standard (~15 sq ft/person) since participants self-regulate and are not all active simultaneously. For active open gym use 25 sq ft/person.",
          source:"NRPA Open Access Programming Guidelines"
        };
        break;
      }
      case "league": {
        // Court-based: NBA half court = 47×50, full = 94×50 (4700 sq ft)
        // Soccer/baseball use field size
        if (!ct && !sf) { setResult({error:"Enter number of courts or field size."}); return; }
        const perCourt = ct ? ct * 10 : Math.floor(sf/470);
        res = {
          label:"League (court/field-based)",
          single: perCourt,
          note:`Standard basketball: 10 players per court (5v5). Volleyball: 12 per court (6v6). Soccer: 14–22 per field depending on format. ${ct ? `${ct} court(s) × 10 players = ${perCourt} participants.` : `${sf} sq ft ÷ 470 sq ft/court ≈ ${perCourt} participants.`}`,
          source:"NRPA Sports League Programming; IPRA League Standards"
        };
        break;
      }
      case "camp": {
        // ACA: 6:1 ratio for ages 6–8, 8:1 for 9–14, 10:1 for 15+
        // Minimum indoor space: 35 sq ft per camper
        if (!cp && !sf) { setResult({error:"Enter number of staff or indoor space."}); return; }
        const byStaff_young = cp * 6;
        const byStaff_mid   = cp * 8;
        const byStaff_older = cp * 10;
        const bySpace       = sf ? Math.floor(sf/35) : null;
        res = {
          label:"Day Camp",
          byStaff_young, byStaff_mid, byStaff_older, bySpace,
          note:"American Camp Association (ACA) ratio standards: ages 6–8 = 6:1, ages 9–14 = 8:1, ages 15+ = 10:1. Illinois DCFS licensing may require stricter ratios — always verify with your local licensing authority. Indoor space standard: 35 sq ft per camper minimum.",
          source:"American Camp Association (ACA) Accreditation Standards; Illinois DCFS Child Care Licensing"
        };
        break;
      }
      case "event": {
        if (!sf) { setResult({error:"Enter venue size in square feet."}); return; }
        const standing  = Math.floor(sf/6);
        const mingling  = Math.floor(sf/10);
        const seated    = Math.floor(sf/15);
        res = {
          label:"Community Event",
          standing, mingling, seated,
          note:"Event capacity varies by format. Standing/festival: ~6 sq ft/person. Mingling/reception: ~10 sq ft/person. Seated with tables: ~15 sq ft/person. Always check fire code occupancy limits — they override all other calculations.",
          source:"International Building Code / NFPA 101 Life Safety Code; NRPA Event Programming Guide"
        };
        break;
      }
      case "event_large": {
        if (!sf) { setResult({error:"Enter outdoor or indoor venue size in square feet."}); return; }
        const outdoor   = Math.floor(sf/10);
        const indoor    = Math.floor(sf/6);
        res = {
          label:"Large Event",
          outdoor, indoor,
          note:"Large outdoor events: ~10 sq ft/person for comfortable circulation. Indoor large events: ~6 sq ft/person standing. For events with activities/booths, reduce by 30–40% for activity footprint. Always obtain venue fire code maximums.",
          source:"NFPA 101; NRPA Event Operations Standards; IPRA Large Event Planning Guidelines"
        };
        break;
      }
      case "contractual": {
        if (!sf) { setResult({error:"Enter room or space size in square feet."}); return; }
        const capacity = Math.floor(sf/30);
        res = {
          label:"Contractual / Instructional Class",
          single: capacity,
          note:"For contractual classes (martial arts, dance, enrichment), use 25–35 sq ft per participant depending on activity. Martial arts and dance require more space for movement; seated enrichment classes less.",
          source:"NRPA Programming Standards; ACSM Facility Guidelines"
        };
        break;
      }
      case "production": {
        if (!sf) { setResult({error:"Enter rehearsal/performance space in square feet."}); return; }
        const rehearsal   = Math.floor(sf/40);
        const performance = Math.floor(sf/6);
        res = {
          label:"Production / Performing Arts",
          rehearsal, performance,
          note:"Rehearsal space: ~40 sq ft per performer. Performance/audience seating: ~6–8 sq ft per seat. Preschool classroom space: 35 sq ft per child (Illinois DCFS requirement).",
          source:"Illinois DCFS Child Care Standards; NRPA Arts Programming Guidelines"
        };
        break;
      }
      default:
        break;
    }
    setResult(res);
  }

  const needsSqft  = selected && ["fitness","class","dropin","league","event","event_large","contractual","production"].includes(selected.key) && !courts;
  const needsCourts= selected && selected.key==="league";
  const needsCamp  = selected && selected.key==="camp";

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1.5 uppercase tracking-wide">Program Type</label>
        <select value={progType} onChange={e=>{setProgType(e.target.value);setResult(null);}}
          className="w-full text-sm rounded border border-slate-200 px-3 py-2 bg-white">
          <option value="">— Select a program type —</option>
          {CALC_TYPES.map(t=><option key={t.label}>{t.label}</option>)}
        </select>
      </div>

      {selected&&(
        <div className="space-y-3">

          {/* Method toggle — sqft vs instructor ratio */}
          {selected.key!=="camp"&&selected.key!=="league"&&(
            <div className="flex gap-2">
              {[["sqft","By Space (sq ft)"],["ratio","By Instructor Ratio"]].map(([val,label])=>(
                <button key={val} onClick={()=>{setInstMethod(val);setResult(null);}}
                  className="flex-1 py-1.5 text-xs font-bold rounded border transition"
                  style={instMethod===val
                    ?{background:"#00A9CE",color:"#ffffff",borderColor:"#00A9CE"}
                    :{background:"#ffffff",color:"#A09080",borderColor:"rgba(92,70,43,0.15)"}}>
                  {label}
                </button>
              ))}
            </div>
          )}

          {(needsSqft||needsCourts)&&instMethod==="sqft"&&(
            <div className="grid grid-cols-2 gap-3">
              {needsSqft&&(
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Room / Space Size (sq ft)</label>
                  <input type="number" value={sqft} onChange={e=>setSqft(e.target.value)}
                    placeholder="e.g. 1200"
                    className="w-full text-sm rounded border border-slate-200 px-3 py-2"/>
                </div>
              )}
              {needsCourts&&(
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Number of Courts / Fields</label>
                  <input type="number" value={courts} onChange={e=>setCourts(e.target.value)}
                    placeholder="e.g. 2"
                    className="w-full text-sm rounded border border-slate-200 px-3 py-2"/>
                </div>
              )}
            </div>
          )}
          {/* Instructor ratio inputs */}
          {instMethod==="ratio"&&selected.key!=="camp"&&selected.key!=="league"&&(
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Number of Instructors / Staff</label>
                  <input type="number" value={numInst} onChange={e=>setNumInst(e.target.value)}
                    placeholder="e.g. 2"
                    className="w-full text-sm rounded border border-slate-200 px-3 py-2"/>
                </div>
                <div className="flex flex-col justify-end pb-0.5">
                  {INST_RATIOS[selected.key]&&(
                    <div className="text-xs text-slate-500 leading-relaxed">
                      <span className="font-semibold text-slate-700">Standard ratio: </span>
                      {INST_RATIOS[selected.key].low===INST_RATIOS[selected.key].high||INST_RATIOS[selected.key].high===0
                        ? `1:${INST_RATIOS[selected.key].low}`
                        : `1:${INST_RATIOS[selected.key].low} – 1:${INST_RATIOS[selected.key].high}`}
                    </div>
                  )}
                </div>
              </div>
              <button onClick={()=>{
                const n=parseInt(numInst)||0;
                if(!n){setResult({error:"Enter the number of instructors or staff."});return;}
                const ratio=INST_RATIOS[selected.key];
                if(!ratio||ratio.low===0){setResult({error:"Instructor ratio not applicable for this program type."});return;}
                setResult({
                  label:selected.label+" — By Instructor Ratio",
                  ratioLow:  ratio.high>0?n*ratio.low:null,
                  ratioHigh: ratio.high>0?n*ratio.high:null,
                  ratioSingle: ratio.high===0?n*ratio.low:null,
                  note: ratio.note,
                  source:"NRPA Programming Standards; ACSM Facility Guidelines; ACA Accreditation Standards"
                });
              }}
                className="px-4 py-2 text-sm font-bold rounded text-white"
                style={{background:"#00A9CE"}}>
                Calculate by Ratio →
              </button>
            </div>
          )}

          {needsCamp&&(
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Number of Staff (for ratio)</label>
                <input type="number" value={campers} onChange={e=>setCampers(e.target.value)}
                  placeholder="e.g. 4"
                  className="w-full text-sm rounded border border-slate-200 px-3 py-2"/>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Indoor Space (sq ft, optional)</label>
                <input type="number" value={sqft} onChange={e=>setSqft(e.target.value)}
                  placeholder="e.g. 2000"
                  className="w-full text-sm rounded border border-slate-200 px-3 py-2"/>
              </div>
            </div>
          )}
          <button onClick={calculate}
            className="px-4 py-2 text-sm font-bold rounded text-white"
            style={{background:"#00A9CE"}}>
            Calculate Capacity →
          </button>
        </div>
      )}

      {result&&(
        <div className="rounded border overflow-hidden" style={{borderColor:"rgba(0,169,206,0.25)"}}>
          {result.error?(
            <div className="px-4 py-3 text-sm text-orange-700 bg-orange-50">{result.error}</div>
          ):(
            <>
              <div className="px-4 py-2.5 text-xs font-bold uppercase" style={{background:"rgba(0,169,206,0.08)",color:"#00A9CE",letterSpacing:"0.10em",borderBottom:"1px solid rgba(0,169,206,0.15)"}}>
                {result.label} — Estimated Capacity
              </div>
              <div className="px-4 py-4 space-y-3">
                {/* Fitness */}
                {result.conservative!=null&&(
                  <div className="grid grid-cols-3 gap-3 text-center">
                    {[["Conservative",result.conservative,"#F6AB00"],["Standard",result.standard,"#00A9CE"],["Maximum",result.maximum,"#84BD00"]].map(([label,val,color])=>(
                      <div key={label} className="rounded p-3" style={{background:"rgba(0,0,0,0.03)",border:"1px solid rgba(0,0,0,0.06)"}}>
                        <div className="text-2xl font-bold" style={{color}}>{val}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{label}</div>
                      </div>
                    ))}
                  </div>
                )}
                {/* Class */}
                {result.seated!=null&&(
                  <div className="grid grid-cols-2 gap-3 text-center">
                    {[["Seated / Craft",result.seated,"#00A9CE"],["Movement-based",result.movement,"#F6AB00"]].map(([label,val,color])=>(
                      <div key={label} className="rounded p-3" style={{background:"rgba(0,0,0,0.03)",border:"1px solid rgba(0,0,0,0.06)"}}>
                        <div className="text-2xl font-bold" style={{color}}>{val}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{label}</div>
                      </div>
                    ))}
                  </div>
                )}
                {/* Camp */}
                {result.byStaff_young!=null&&(
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      {[["Ages 6–8 (6:1)",result.byStaff_young,"#E35205"],["Ages 9–14 (8:1)",result.byStaff_mid,"#F6AB00"],["Ages 15+ (10:1)",result.byStaff_older,"#84BD00"]].map(([label,val,color])=>(
                        <div key={label} className="rounded p-2.5" style={{background:"rgba(0,0,0,0.03)",border:"1px solid rgba(0,0,0,0.06)"}}>
                          <div className="text-xl font-bold" style={{color}}>{val}</div>
                          <div className="text-xs text-slate-500 mt-0.5 leading-tight">{label}</div>
                        </div>
                      ))}
                    </div>
                    {result.bySpace&&(
                      <div className="text-sm text-center text-slate-600">Indoor space limit: <span className="font-bold" style={{color:"#00A9CE"}}>{result.bySpace} campers</span> (35 sq ft/person)</div>
                    )}
                  </div>
                )}
                {/* Event */}
                {result.standing!=null&&(
                  <div className="grid grid-cols-3 gap-2 text-center">
                    {[["Standing / Festival",result.standing,"#84BD00"],["Mingling / Reception",result.mingling,"#00A9CE"],["Seated w/ Tables",result.seated,"#F6AB00"]].map(([label,val,color])=>(
                      <div key={label} className="rounded p-2.5" style={{background:"rgba(0,0,0,0.03)",border:"1px solid rgba(0,0,0,0.06)"}}>
                        <div className="text-xl font-bold" style={{color}}>{val}</div>
                        <div className="text-xs text-slate-500 mt-0.5 leading-tight">{label}</div>
                      </div>
                    ))}
                  </div>
                )}
                {/* Ratio result */}
                {result.ratioLow!=null&&(
                  <div className="grid grid-cols-2 gap-3 text-center">
                    {[["Conservative (1:"+Math.round(result.ratioLow/parseInt(numInst||1))+")",result.ratioLow,"#F6AB00"],
                      ["Maximum (1:"+Math.round(result.ratioHigh/parseInt(numInst||1))+")",result.ratioHigh,"#84BD00"]
                    ].map(([label,val,color])=>(
                      <div key={label} className="rounded p-3" style={{background:"rgba(0,0,0,0.03)",border:"1px solid rgba(0,0,0,0.06)"}}>
                        <div className="text-2xl font-bold" style={{color}}>{val}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{label}</div>
                      </div>
                    ))}
                  </div>
                )}
                {result.ratioSingle!=null&&(
                  <div className="text-center">
                    <div className="text-4xl font-bold" style={{color:"#00A9CE"}}>{result.ratioSingle}</div>
                    <div className="text-sm text-slate-500 mt-1">participants (1:{Math.round(result.ratioSingle/parseInt(numInst||1))} ratio)</div>
                  </div>
                )}
                {/* Single value */}
                {result.single!=null&&(
                  <div className="text-center">
                    <div className="text-4xl font-bold" style={{color:"#00A9CE"}}>{result.single}</div>
                    <div className="text-sm text-slate-500 mt-1">participants</div>
                  </div>
                )}
                {/* Production */}
                {result.rehearsal!=null&&(
                  <div className="grid grid-cols-2 gap-3 text-center">
                    {[["Rehearsal capacity",result.rehearsal,"#00A9CE"],["Audience seating",result.performance,"#84BD00"]].map(([label,val,color])=>(
                      <div key={label} className="rounded p-3" style={{background:"rgba(0,0,0,0.03)",border:"1px solid rgba(0,0,0,0.06)"}}>
                        <div className="text-2xl font-bold" style={{color}}>{val}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{label}</div>
                      </div>
                    ))}
                  </div>
                )}
                {/* Large event outdoor/indoor */}
                {result.outdoor!=null&&(
                  <div className="grid grid-cols-2 gap-3 text-center">
                    {[["Outdoor",result.outdoor,"#84BD00"],["Indoor",result.indoor,"#00A9CE"]].map(([label,val,color])=>(
                      <div key={label} className="rounded p-3" style={{background:"rgba(0,0,0,0.03)",border:"1px solid rgba(0,0,0,0.06)"}}>
                        <div className="text-2xl font-bold" style={{color}}>{val}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{label}</div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="text-xs text-slate-500 leading-relaxed pt-1 border-t border-slate-100">{result.note}</div>
                <div className="text-xs text-slate-400 italic">Source: {result.source}</div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ErrorBoundary wraps the whole app so a runtime error shows a message instead of a blank screen
export default function App(){ return <ErrorBoundary><AppInner/></ErrorBoundary>; }

// When a program is copied forward to a later fiscal year, the fee decided on the
// Master Fee Report becomes the new year's fee and the decision fields reset.
function rollFeeForward(base, source, year){
  const later = toFY(year) && toFY(source.year) && toFY(year) > toFY(source.year);
  if(!later) return base;
  const out={...base};
  if(source.fee_next!=null&&source.fee_next!==""){ out.fee=parseFloat(source.fee_next)||0; if(source.fee_next_nonres!=null&&source.fee_next_nonres!=="") out.fee_ood=parseFloat(source.fee_next_nonres)||null; }
  out.fee_next=null; out.fee_next_nonres=null; out.fee_note="";
  return out;
}

function AppInner() {
  const [tab,setTab]                       = useState("dashboard");
  const [programs,setPrograms]             = useState([]);
  const [editingProgram,setEditingProgram] = useState(null);
  const [addingProgram,setAddingProgram]   = useState(false);
  const [dupProgram,setDupProgram]         = useState(null);
  const [showBulkDup,setShowBulkDup]       = useState(false);
  const [reviewTarget,setReviewTarget]     = useState(null);   // program whose reviews to show after "Program Reviews →"
  const [reviewVisited,setReviewVisited]   = useState(false);  // once visited, Program Review stays mounted (hidden) so you return to the exact review and step you left
  const [cameFromReview,setCameFromReview] = useState(false);  // program form opened from a review: show "Back to review" and return there after Save
  useEffect(()=>{ if(tab==="review") setReviewVisited(true); },[tab]);
  const openProgramFromReview = p=>{ setReviewTarget(null); setCameFromReview(true); setEditingProgram(p); setAddingProgram(false); setTab("programs"); };
  const [reviewListRequest,setReviewListRequest]=useState(0);
  const backToReview = ()=>{ setEditingProgram(null); setAddingProgram(false); setCameFromReview(false); setTab("review"); };
  // Persisted Programs list filters — survive program open/close
  const currentFY = (()=>{const d=new Date();const y=d.getMonth()>=DISTRICT_CONFIG.fyStartMonth?d.getFullYear():d.getFullYear()-1;return `${String(y).slice(-2)}-${String(y+1).slice(-2)}`;})();
  const [plFilters,setPlFilters]           = useState({staff:new Set(),area:new Set(),season:new Set(),year:new Set([currentFY])});
  const [plSearch,setPlSearch]             = useState("");
  const [plShowArchived,setPlShowArchived] = useState(false);
  const [loading,setLoading]               = useState(true);
  const [saving,setSaving]                 = useState(false);
  const [returnToYear,setReturnToYear]     = useState(null);
  const [error,setError]                   = useState(null);
  const [staffName,setStaffName]           = useState(()=>localStorage.getItem("bgpd_staff_name")||"");
  const [viewAsManager,setViewAsManager]   = useState(()=>MANAGER_NAMES.includes((localStorage.getItem("bgpd_staff_name")||"" ).toLowerCase().trim()));
  const isManager = MANAGER_NAMES.includes(staffName.toLowerCase().trim());
  const effectiveManager = isManager && viewAsManager;

  const fetchAll = useCallback(async(attempt=1)=>{
    // Only the first load shows the full page "Loading" screen.  Later refreshes
    // (after a save) update the data in place so the screen you are on, its
    // scroll position and anything you were typing all stay put.
    if(!_loadedOnce) setLoading(true);
    setError(null);
    const timeout = new Promise((_,rej)=>setTimeout(()=>rej(new Error("timeout")),10000));
    try {
      const [{data:p, error:fe}, {data:cfgData}, {data:scData}, {data:tsData}] = await Promise.race([
        Promise.all([
          supabase.from("programs").select("*").order("created_at",{ascending:false}),
          supabase.from("fy_config").select("*"),
          supabase.from("staff_costs").select("*"),
          supabase.from("time_standards").select("*"),
        ]),
        timeout.then(()=>{ throw new Error("timeout"); })
      ]);
      if(fe) throw fe;
      if(cfgData) {
        _fyConfig = {};
        cfgData.forEach(row=>{ _fyConfig[row.fiscal_year] = row; });
      }
      if(scData) {
        _staffCosts = {};
        scData.forEach(row=>{ _staffCosts[staffKey(row.staff_name)] = row; });
      }
      if(tsData) {
        _timeStandards = {};
        tsData.forEach(row=>{ _timeStandards[row.key] = parseFloat(row.hours); });
      }
      const normalized=(p||[])
        .filter(prog=>!prog.is_deleted)
        .map(prog=>{
          if(prog.year&&/^\d{4}$/.test(String(prog.year))){
            return {...prog, year:toFY(prog.year)};
          }
          return prog;
        });
      setPrograms(normalized.filter(p=>!p.is_deleted));
      _loadedOnce=true;
    } catch(err) {
      if(attempt < 3) {
        setTimeout(()=>fetchAll(attempt+1), 2000*attempt);
      } else {
        setError(err.message==="timeout"
          ? "Could not reach the database. Check your connection and try again."
          : "Failed to load programs: "+err.message);
      }
    } finally {
      setLoading(false);
    }
  },[]);

  useEffect(()=>{ if(staffName) fetchAll(); else setLoading(false); },[staffName,fetchAll]);

  const handleConfirmName = name => { localStorage.setItem("bgpd_staff_name",name); setStaffName(name); };

  const handleSaveProgram = async p => {
    setSaving(true); setError(null);
    try {
      const data = cleanForDB(p);
      if(data.id){
        const{error:e}=await supabase.from("programs").update(data).eq("id",data.id);
        if(e) throw e;
        await fetchAll(); setReturnToYear(toFY(data.year));
        if(cameFromReview){ backToReview(); }
        else { setEditingProgram(null); setAddingProgram(false); setTab("programs"); }
      } else {
        const{data:inserted,error:e}=await supabase.from("programs").insert(data).select().single();
        if(e) throw e;
        await fetchAll(); setAddingProgram(false);
        if(inserted){ setReturnToYear(toFY(inserted.year)); setEditingProgram(inserted); setTab("programs"); }
        else { setEditingProgram(null); setTab("programs"); }
      }
    } catch(e){ setError("Failed to save: "+(e.message||"unknown error")); }
    setSaving(false);
  };

  const handleSaveProgramAndStay = async p => {
    // Saves to DB but does NOT navigate away and does NOT call fetchAll (avoids loading flash)
    setSaving(true); setError(null);
    try {
      const data = cleanForDB(p);
      if(data.id){
        const{error:e}=await supabase.from("programs").update(data).eq("id",data.id);
        if(e) throw e;
        // Update local programs array in place — no fetchAll needed
        setPrograms(prev=>prev.map(x=>x.id===data.id?{...x,...data}:x));
      } else {
        const{data:inserted,error:e}=await supabase.from("programs").insert(data).select().single();
        if(e) throw e;
        if(inserted){
          setPrograms(prev=>[inserted,...prev]);
          setEditingProgram(inserted);
        }
      }
    } catch(e){ setError("Failed to save: "+(e.message||"unknown error")); }
    setSaving(false);
  };

  // Soft delete, same as bulk delete — keeps the decision log and lets a manager restore it
  const handleDeleteProgram = async id => {
    setSaving(true);
    const yr=toFY(programs.find(p=>p.id===id)?.year||"");
    const {error:de}=await supabase.from("programs").update({
      is_deleted:true, deleted_by:staffName, deleted_at:new Date().toISOString(), is_archived:true
    }).eq("id",id);
    if(de) setError("Failed to delete program: "+de.message);
    else { await fetchAll(); if(yr) setReturnToYear(yr); setEditingProgram(null); setAddingProgram(false); setTab("programs"); }
    setSaving(false);
  };

  const handleArchiveProgram = async (id, archive) => {
    setSaving(true);
    const {error:ae}=await supabase.from("programs").update({is_archived: archive}).eq("id", id);
    if(ae) setError("Failed to archive program: "+ae.message);
    else { await fetchAll(); setEditingProgram(null); setAddingProgram(false); setTab("programs"); }
    setSaving(false);
  };

  const handleBulkArchive = async (ids, archive) => {
    setSaving(true);
    const {error}=await supabase.from("programs").update({is_archived: archive}).in("id", ids);
    if(error) setError("Failed to bulk "+(archive?"archive":"restore")+": "+error.message);
    else await fetchAll();
    setSaving(false);
  };

  const handleBulkDelete = async ids => {
    setSaving(true);
    const {error}=await supabase.from("programs").update({
      is_deleted:true, deleted_by:staffName, deleted_at:new Date().toISOString(), is_archived:true
    }).in("id", ids);
    if(error) setError("Failed to bulk delete: "+error.message);
    else await fetchAll();
    setSaving(false);
  };

  const handleDuplicate = async (source,{season,year,carry}) => {
    setSaving(true); setError(null);
    try {
      const base = cleanForDB(source);
      delete base.id; delete base.created_at;
      const actClear = {act_capacity:0,act_enrollment:0,act_revenue:0,act_personnel:0,act_commodities:0,act_contractuals:0,act_other1:0,act_other2:0,act_facility_hours:0,act_program_type:"",act_custom_workload:0,act_clubhouse_fee:0,clubhouse_alloc:null,clubhouse_alloc_act:null};
      const antClear = carry ? {} : {ant_capacity:0,ant_enrollment:0,ant_revenue:0,ant_personnel:0,ant_commodities:0,ant_contractuals:0,ant_other1:0,ant_other2:0,ant_facility_hours:0,ant_program_type:"",ant_custom_workload:0};
      const{error:e}=await supabase.from("programs").insert({...rollFeeForward(base,source,year),...actClear,...antClear,season,year});
      if(e) throw e;
      await fetchAll(); setDupProgram(null); setEditingProgram(null); setAddingProgram(false); setTab("programs");
    } catch(e){ setError("Failed to duplicate: "+(e.message||"unknown error")); }
    setSaving(false);
  };

  const handleBulkDuplicate = async ({ids,season,year,carry}) => {
    setSaving(true); setError(null);
    try {
      const sources = programs.filter(p=>ids.includes(p.id));
      const inserts = sources.map(source=>{
        const base = cleanForDB(source);
        delete base.id; delete base.created_at;
        const actClear = {act_capacity:0,act_enrollment:0,act_revenue:0,act_personnel:0,act_commodities:0,act_contractuals:0,act_other1:0,act_other2:0,act_facility_hours:0,act_program_type:"",act_custom_workload:0,act_clubhouse_fee:0,clubhouse_alloc:null,clubhouse_alloc_act:null};
        const antClear = carry ? {} : {ant_capacity:0,ant_enrollment:0,ant_revenue:0,ant_personnel:0,ant_commodities:0,ant_contractuals:0,ant_other1:0,ant_other2:0,ant_facility_hours:0,ant_program_type:"",ant_custom_workload:0};
        return {...rollFeeForward(base,source,year),...actClear,...antClear,season,year};
      });
      const{error:e}=await supabase.from("programs").insert(inserts);
      if(e) throw e;
      await fetchAll(); setShowBulkDup(false); setTab("programs");
    } catch(e){ setError("Failed to bulk duplicate: "+(e.message||"unknown error")); }
    setSaving(false);
  };

  // Staff see the Time Survey only once a manager has opened it for a fiscal year
  const surveyOpen = Object.values(_fyConfig).some(r=>r&&r.survey_open);
  const tabs = [
    {id:"dashboard",label:"Dashboard"},
    {id:"programs",label:"Programs"},
    {id:"review",label:"Program Review"},
    ...(effectiveManager||surveyOpen?[{id:"survey",label:"Time Survey"}]:[]),
    {id:"history",label:"Multi-Season"},
    {id:"kpi",label:"Guide & Resources"},
    ...(effectiveManager?[{id:"capital",label:"Capital"}]:[]),
  ];
  const showingForm = editingProgram||addingProgram;

  if(!staffName) return <StaffSetup onConfirm={handleConfirmName}/>;

  return (
    <div className="min-h-screen" style={{background:"#F8F7F4",fontFamily:"'Nunito Sans',Arial,sans-serif"}}>
      {dupProgram&&(
        <DupModal program={dupProgram} onConfirm={opts=>handleDuplicate(dupProgram,opts)} onCancel={()=>setDupProgram(null)}/>
      )}
      {showBulkDup&&(
        <BulkDupModal programs={programs} onConfirm={handleBulkDuplicate} onCancel={()=>setShowBulkDup(false)}/>
      )}

      <header style={{backgroundColor:"#ffffff",borderBottom:"1px solid rgba(92,70,43,0.12)"}}>
        <div className="max-w-5xl mx-auto flex items-center justify-between px-4" style={{height:"60px"}}>
          <div className="flex items-center gap-3">
            <BGPDLogo size={32}/>
            <div>
              <div className="font-bold text-sm leading-tight" style={{color:"#5C462B",letterSpacing:"0.08em",textTransform:"uppercase"}}>{DISTRICT_CONFIG.name}</div>
              <div className="text-xs font-semibold tracking-widest uppercase" style={{color:"#00A9CE"}}>
                {staffName}{isManager?(effectiveManager?" · Manager View":" · Staff View"):""}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isManager&&(
              <button onClick={()=>setViewAsManager(v=>!v)}
                className="text-xs font-bold px-3 py-1.5 transition"
                style={effectiveManager
                  ? {background:"none",border:"1px solid rgba(0,169,206,0.40)",color:"#00A9CE",borderRadius:"2px"}
                  : {background:"#00A9CE",border:"1px solid #00A9CE",color:"#ffffff",borderRadius:"2px"}}>
                {effectiveManager?"⇄ Staff View":"⇄ Manager View"}
              </button>
            )}
            <button onClick={()=>{setAddingProgram(true);setEditingProgram(null);setTab("programs");}}
              className="text-xs font-bold px-3 py-1.5 transition"
              style={{background:"#00A9CE",color:"#ffffff",borderRadius:"2px",border:"1px solid #00A9CE"}}>+ Add Program</button>
            <button onClick={()=>{localStorage.removeItem("bgpd_staff_name");setStaffName("");}}
              className="text-xs px-2 py-1.5 transition"
              style={{color:"#6B5744",background:"none",border:"none"}}>Switch</button>
          </div>
        </div>
      </header>

      <nav style={{backgroundColor:"#ffffff",borderBottom:"1px solid rgba(92,70,43,0.10)"}}>
        <div className="max-w-5xl mx-auto flex gap-0 px-4 overflow-x-auto">
          {tabs.map(t=>(
            <button key={t.id} onClick={()=>{setTab(t.id);setEditingProgram(null);setAddingProgram(false);setReviewTarget(null);setCameFromReview(false);if(t.id==="review") setReviewListRequest(k=>k+1);}}
              className="px-4 py-3 text-xs font-bold whitespace-nowrap transition"
              style={{
                letterSpacing:"0.10em",
                textTransform:"uppercase",
                borderBottom: tab===t.id ? "2px solid #00A9CE" : "2px solid transparent",
                color: tab===t.id ? "#00A9CE" : "#A09080",
                background:"none",
                borderTop:"none",borderLeft:"none",borderRight:"none"
              }}>{t.label}</button>
          ))}
        </div>
      </nav>

      <main className="max-w-5xl mx-auto px-4 py-6">
        {error&&(
          <div className="mb-4 px-4 py-3 text-sm flex justify-between" style={{background:"#FAE8D8",border:"1px solid rgba(227,82,5,0.2)",color:"#E35205",borderRadius:"4px"}}>
            {error}<button onClick={()=>setError(null)} className="font-bold ml-4">×</button>
          </div>
        )}
        {loading ? (
          <div className="text-center py-20" style={{color:"#6B5744",fontFamily:"'Nunito Sans',Arial,sans-serif"}}>Loading programs...</div>
        ) : (
          <>
            {tab==="dashboard"&&!showingForm&&(
              <Dashboard programs={programs} staffName={staffName} isManager={effectiveManager}
                onEdit={p=>{setEditingProgram(p);setTab("programs");}}
                onAddProgram={()=>{setAddingProgram(true);setTab("programs");}}/>
            )}
            {tab==="programs"&&!showingForm&&(
              <ProgramsList
                programs={programs} isManager={effectiveManager} staffName={staffName}
                onEdit={setEditingProgram}
                onAdd={()=>setAddingProgram(true)}
                onBulkDup={()=>setShowBulkDup(true)}
                onDupSingle={setDupProgram}
                filters={plFilters} onFiltersChange={setPlFilters}
                search={plSearch} onSearchChange={setPlSearch}
                showArchived={plShowArchived} onShowArchivedChange={setPlShowArchived}
                onBulkArchive={handleBulkArchive}
                onBulkDelete={handleBulkDelete}/>
            )}
            {tab==="programs"&&showingForm&&(
              <ProgramForm
                initial={editingProgram||null}
                staffName={staffName}
                isManager={effectiveManager}
                programs={programs}
                onSave={handleSaveProgram}
                onSaveAndStay={handleSaveProgramAndStay}
                onDelete={handleDeleteProgram}
                onArchive={handleArchiveProgram}
                onDuplicate={p=>setDupProgram(p)}
                onOpenReviews={p=>{setReviewTarget(p);setEditingProgram(null);setAddingProgram(false);setCameFromReview(false);setTab("review");}}
                onBackToReview={cameFromReview?backToReview:null}
                onCancel={()=>{if(cameFromReview){backToReview();return;} if(editingProgram?.year) setReturnToYear(toFY(editingProgram.year));setEditingProgram(null);setAddingProgram(false);}}
                saving={saving}/>
            )}
            {tab==="history"&&(
              <MultiSeasonView programs={programs} onEdit={p=>{setEditingProgram(p);setTab("programs");}} staffName={staffName} isManager={effectiveManager}/>
            )}
            {tab==="kpi"&&<Reference isManager={effectiveManager} db={supabase} programs={programs} staffName={staffName}
              onConfigChanged={()=>fetchAll()}
              onOpenProgram={p=>{setReviewTarget(null);setEditingProgram(p);setAddingProgram(false);setTab("programs");}}/>}
            {reviewVisited&&(
              <div style={tab==="review"?undefined:{display:"none"}}>
                <ProgramReviewSection db={supabase} programs={programs} staffName={staffName} isManager={effectiveManager}
                  targetProgram={reviewTarget} listRequest={reviewListRequest}
                  onOpenProgram={openProgramFromReview}/>
              </div>
            )}
            {tab==="survey"&&(
              <TimeSurveyTab db={supabase} programs={programs} staffName={staffName} isManager={effectiveManager} onApplied={()=>fetchAll()}/>
            )}
            {tab==="capital"&&effectiveManager&&(
              <CapitalTab db={supabase} staffName={staffName}/>
            )}
          </>
        )}
      </main>
    </div>
  );
}
// ─── Capital tab (manager only) ───────────────────────────────────────────────
// Parks, facilities and the capital asset inventory (the hot list), the capital
// investment framework, condition and risk, backlog and condition index, the
// reinvestment requirement and a funding model, capital history, the ADA plan,
// cost per acre, fleet scoring and the annual review.  Data lives in cap_* tables.
const CAP_STATUS = [["open","Open"],["planned","Planned"],["funded","Funded"],["in_progress","In progress"],["done","Done"],["removed","Removed, not replaced"]];
const CAP_PRIORITY_DEF = {0:"Past due or a safety issue.  Should already have been done.",1:"Needed now: within the next one to two budget years.",2:"Soon: three to five years out.",3:"Later: beyond five years, or recently replaced."};
const CAP_COND_DEFAULT = [{v:1,label:"Very good",desc:"New or recently rehabilitated.  Fit for the future."},{v:2,label:"Good",desc:"Some wear, a few elements with deficiencies.  Adequate for now."},{v:3,label:"Fair",desc:"General deterioration, some significant deficiencies.  Requires attention within five years."},{v:4,label:"Poor",desc:"Mostly below standard, many elements near end of life.  At risk; replace within a year or two."},{v:5,label:"Critical",desc:"Beyond expected life or widespread advanced deterioration.  Unfit for sustained service; replace now or remove."}];
const CAP_CRIT = {1:{label:"Safety and operations",short:"Safety",w:3,color:"#9A3A12"},2:{label:"Deterioration",short:"Wear",w:2,color:"#8A5E00"},3:{label:"Appearance",short:"Look",w:1,color:"#4A6B00"}};
const CAP_DEFAULT_RULES = [{match:"sign|bench|furniture|shade|sealer|tuckpoint|masonry|repellent|paint|landscap",cls:3},{match:"fenc|dasher|goal|backstop|bleacher|dugout|scoreboard",cls:2},{match:"shelter|pavil|guard house|canopy|gazebo",cls:2},{match:"playground|play equipment|surfac|pour in place|rubber",cls:1},{match:"path|trail|walk|sidewalk",cls:1},{match:"court|pickleball|tennis|basketball|rink",cls:1},{match:"field|pitch|turf",cls:1},{match:"light",cls:1},{match:"roof|hvac|boiler|chiller|elevator|fire alarm|sprinkler",cls:1},{match:"pool|liner|slide|water feature|life floor|bath house",cls:1},{match:"parking|lot|road|drive|access",cls:2},{match:"ford|dodge|gmc|volkswagen|truck|van|#",cls:2}];
const CIF_CATS = [
  {key:"visits",     label:"Annual visits",              field:"score_visits",     help:"Placer visits for the park.  Busier parks score lower (more need)."},
  {key:"amenities",  label:"Number of amenities",        field:"score_amenities",  help:"How much is in the park.  More amenities score lower."},
  {key:"population", label:"Population in service area", field:"score_population", help:"People within the park's service area.  More people score lower."},
  {key:"school",     label:"School adjacent",            field:"score_school",     help:"Shared use with a school scores lower."},
  {key:"condition",  label:"Condition of amenities",     field:"score_condition",  help:"Overall condition.  Worse condition scores lower."},
  {key:"ada",        label:"Open ADA items",             field:"score_ada",        help:"Open barriers from the transition plan.  More open items score lower."},
  {key:"invest",     label:"Years since last investment",field:"_score_invest",    help:"Computed from capital history.  Longer since the last capital dollar scores lower.  Weight 0 turns it off.",computed:true},
  {key:"trend",      label:"Visit trend",                field:"_score_trend",     help:"Computed from Placer 2023 to 2024.  Rising use scores lower.  Weight 0 turns it off.",computed:true},
  {key:"equity",     label:"Equity (manual)",            field:"equity_score",     help:"Optional 0 to 4 you enter per park from census data (income, youth share).  Lower means more need.  Weight 0 turns it off.",manual:true},
];
const CAP_DEFAULT_WEIGHTS = {visits:0.15,amenities:0.10,population:0.20,school:0.05,condition:0.30,ada:0.20,invest:0,trend:0,equity:0};
function capCurrentFY(){const d=new Date();const y=d.getMonth()>=DISTRICT_CONFIG.fyStartMonth?d.getFullYear():d.getFullYear()-1;return `${String(y).slice(-2)}-${String(y+1).slice(-2)}`;}
function capFYtoYear(fy){const m=/^(\d{2})-(\d{2})$/.exec(fy||"");return m?2000+parseInt(m[1]):new Date().getFullYear();}
function capYearToFY(y){return `${String(y).slice(-2)}-${String(y+1).slice(-2)}`;}
const capMoney=(v,dec=0)=>v===null||v===undefined||isNaN(v)?"—":"$"+Number(v).toLocaleString("en-US",{maximumFractionDigits:dec,minimumFractionDigits:dec});
const capMoneyK=v=>v===null||v===undefined||isNaN(v)?"—":Math.abs(v)>=1e6?"$"+(v/1e6).toFixed(2)+"M":Math.abs(v)>=1e3?"$"+Math.round(v/1e3)+"k":"$"+Math.round(v);
const capNum=v=>v===null||v===undefined||isNaN(v)?"—":Number(v).toLocaleString("en-US",{maximumFractionDigits:1});
const capOpen=it=>it.status!=="done"&&it.status!=="removed";
function capLifeUsed(it,thisYear){if(!it.install_year||!it.useful_life)return null;return (thisYear-it.install_year)/it.useful_life;}
function capCondFactor(it,thisYear){if(it.condition>=1&&it.condition<=5)return it.condition;const u=capLifeUsed(it,thisYear);if(u===null)return 3;return u<0.4?1:u<0.8?2:u<1?3:u<1.25?4:5;}
function capCritClass(it,rules){const t=`${it.name||""} ${it.item_type||""}`.toLowerCase();for(const r of (rules||CAP_DEFAULT_RULES)){try{if(new RegExp(r.match,"i").test(t))return r.cls;}catch(e){}}return it.item_type==="vehicle"?2:2;}
function capRisk(it,thisYear,rules){return capCondFactor(it,thisYear)*CAP_CRIT[capCritClass(it,rules)].w;}
function capEffYear(it,thisYear){const base=it.repl_year||((it.install_year&&it.useful_life)?it.install_year+it.useful_life:null);if(it.condition===5)return base?Math.min(base,thisYear):thisYear;if(it.condition===4)return base?Math.min(base,thisYear+1):thisYear+1;if(it.condition===3)return base?Math.min(base,thisYear+5):thisYear+5;return base;}
function capStale(it,thisYear){if(!it.condition_date)return true;const y=parseInt(String(it.condition_date).slice(0,4));return thisYear-y>=3;}
function capIsBacklog(it,thisYear){if(!capOpen(it)||!(parseFloat(it.repl_cost)>0))return false;const e=capEffYear(it,thisYear);return (e!==null&&e<=thisYear)||it.condition>=4;}
function capFuture(it,thisYear,esc){const c=parseFloat(it.repl_cost)||0;const e=capEffYear(it,thisYear);const n=Math.max(0,(e||thisYear)-thisYear);return c*Math.pow(1+(esc||0),n);}
function capPciBand(p){return p===null?{t:"—",c:"#A09080"}:p<=0.20?{t:"Good",c:"#4A6B00"}:p<0.30?{t:"Fair",c:"#8A5E00"}:{t:"Poor",c:"#E35205"};}
function capInvestScore(years){if(years===null)return 0;return years<=2?4:years<=5?3:years<=10?2:years<=15?1:0;}
function capTrendScore(a){if(!a.visits_2023||!a.visits_2024)return null;const d=(a.visits_2024-a.visits_2023)/a.visits_2023;return d>=0.10?1:d<=-0.10?3:2;}
function capWeightedScore(a,weights){let tot=0,filled=0;CIF_CATS.forEach(c=>{const w=parseFloat(weights[c.key])||0;if(w<=0)return;const v=a[c.field];if(v===null||v===undefined||v==="")return;tot+=parseFloat(v)*w;filled++;});return filled===0?null:tot;}
function capVehicleScore(it,thisYear){const age=it.install_year?thisYear-it.install_year:0;const life=it.useful_life||10;const cost=parseFloat(it.repl_cost)||1;const s=Math.min(1,age/life)*35+Math.min(1,(parseFloat(it.mileage)||0)/(life*15000))*25+Math.min(1,((parseFloat(it.annual_repair_cost)||0)/cost)/0.15)*30+Math.min(1,(parseFloat(it.downtime_days)||0)/20)*10;return Math.round(s);}
function CapTile({label,value,sub,color="#5C462B",onClick}){
  return (<div className="rounded p-3" onClick={onClick} style={{background:"#fff",border:"1px solid rgba(92,70,43,0.12)",cursor:onClick?"pointer":"default"}}>
    <div className="text-xs uppercase font-bold tracking-wide mb-0.5" style={{color:"#5C462B"}}>{label}</div>
    <div className="text-lg font-black" style={{color}}>{value}</div>
    {sub&&<div className="text-xs" style={{color:"#A09080"}}>{sub}</div>}
  </div>);
}
function CapTh({children,right,onClick,active,dir}){
  return <th onClick={onClick} style={{textAlign:right?"right":"left",padding:"6px 8px",fontWeight:700,whiteSpace:"nowrap",cursor:onClick?"pointer":"default",color:active?"#007A99":undefined}}>{children}{active?(dir>0?" ▲":" ▼"):""}</th>;
}
const capTd=(right,extra)=>({padding:"6px 8px",textAlign:right?"right":"left",fontFamily:right?"monospace":undefined,...(extra||{})});
const capThead={color:"#8A7A6A",fontSize:"11px",textTransform:"uppercase",letterSpacing:"0.06em"};
const capCard={background:"#fff",border:"1px solid rgba(92,70,43,0.12)"};
const capInput={border:"1px solid rgba(92,70,43,0.2)"};
const capBtn=(primary)=>primary?{background:"#00A9CE",color:"#fff"}:{background:"#fff",color:"#5C462B",border:"1px solid rgba(92,70,43,0.2)"};
const capPri=p=>p===0?{bg:"#FBE3DA",fg:"#9A3A12",t:"0 · Past due"}:p===1?{bg:"#FFF4DC",fg:"#8A5E00",t:"1 · Now"}:p===2?{bg:"#E6F6FA",fg:"#007A99",t:"2 · Soon"}:p===3?{bg:"#EEF5E0",fg:"#4A6B00",t:"3 · Later"}:{bg:"#F3EFE8",fg:"#6B5744",t:"—"};
const capCondColor=c=>c>=5?"#9A3A12":c===4?"#E35205":c===3?"#8A5E00":c===2?"#4A6B00":"#2F6B2F";
const capRiskColor=r=>r>=12?"#9A3A12":r>=8?"#E35205":r>=5?"#8A5E00":"#4A6B00";

function CapitalTab({db, staffName=""}){
  const [view,setView]=useState("overview");
  const [assets,setAssets]=useState([]);
  const [items,setItems]=useState([]);
  const [rooms,setRooms]=useState([]);
  const [history,setHistory]=useState([]);
  const [ada,setAda]=useState([]);
  const [assessment,setAssessment]=useState([]);
  const [issues,setIssues]=useState([]);
  const [maintSites,setMaintSites]=useState([]);
  const [cfg,setCfg]=useState({cif_weights:CAP_DEFAULT_WEIGHTS,criticality_rules:CAP_DEFAULT_RULES,pci_target:15,escalation:0.03,soft_cost_pct:0,condition_scale:CAP_COND_DEFAULT});
  const [loaded,setLoaded]=useState(false);
  const [err,setErr]=useState("");
  const [msg,setMsg]=useState("");
  const [selected,setSelected]=useState(null);
  const flash=t=>{setMsg(t);setTimeout(()=>setMsg(""),3500);};
  const thisYear=new Date().getFullYear();
  const curFY=capCurrentFY();

  const load=useCallback(async()=>{
    try{
      const [a,i,r,h,d,s,c,iss,ms]=await Promise.all([
        db.from("cap_assets").select("*").order("name"),
        db.from("cap_items").select("*").order("location").order("name"),
        db.from("cap_rooms").select("*").order("facility").order("room"),
        db.from("cap_history").select("*").order("fy"),
        db.from("cap_ada").select("*").order("location"),
        db.from("cap_assessment").select("*").order("ref"),
        db.from("cap_config").select("*"),
        db.from("issues").select("id,asset_id,summary,status,priority,created_at,closed_at,labor_cost,total_parts_cost,wo_type"),
        db.from("assets").select("id,name,type,active"),
      ]);
      const e=[a,i,r,h,d,s,c].find(x=>x&&x.error);
      if(e) throw e.error;
      setAssets(a.data||[]); setItems(i.data||[]); setRooms(r.data||[]); setHistory(h.data||[]); setAda(d.data||[]); setAssessment(s.data||[]);
      setIssues((iss&&iss.data)||[]); setMaintSites((ms&&ms.data)||[]);
      const next={...cfg};
      (c.data||[]).forEach(row=>{ if(row.value!==null&&row.value!==undefined) next[row.key]=row.value; });
      next.cif_weights={...CAP_DEFAULT_WEIGHTS,...(typeof next.cif_weights==="object"?next.cif_weights:{})};
      if(!Array.isArray(next.criticality_rules)) next.criticality_rules=CAP_DEFAULT_RULES;
      if(!Array.isArray(next.condition_scale)) next.condition_scale=CAP_COND_DEFAULT;
      next.pci_target=parseFloat(next.pci_target)||15; next.escalation=parseFloat(next.escalation)||0; next.soft_cost_pct=parseFloat(next.soft_cost_pct)||0;
      setCfg(next);
      setLoaded(true);
    }catch(ex){ setErr("Could not load capital data: "+(ex.message||"unknown error")); setLoaded(true); }
  },[db]);  // eslint-disable-line
  useEffect(()=>{load();},[load]);

  const weights=cfg.cif_weights, rules=cfg.criticality_rules, esc=cfg.escalation, soft=1+(cfg.soft_cost_pct||0);
  const parks=useMemo(()=>assets.filter(a=>a.kind==="park"),[assets]);
  const facilities=useMemo(()=>assets.filter(a=>a.kind==="facility"),[assets]);
  // computed framework inputs per park
  const lastInvest=useMemo(()=>{const m={};history.forEach(h=>{const y=capFYtoYear(h.fy);[h.location,h.facility].forEach(k=>{if(k&&(m[k]===undefined||y>m[k]))m[k]=y;});});return m;},[history]);
  const scored=useMemo(()=>assets.map(a=>{const yrs=lastInvest[a.name]!==undefined?thisYear-lastInvest[a.name]:null;return {...a,_years_since:yrs,_score_invest:capInvestScore(yrs),_score_trend:capTrendScore(a)};}),[assets,lastInvest,thisYear]);
  const byName=useMemo(()=>Object.fromEntries(scored.map(a=>[a.name,a])),[scored]);
  const parkScore=a=>a?capWeightedScore(a,weights):null;
  const openItems=useMemo(()=>items.filter(capOpen),[items]);
  const backlogItems=useMemo(()=>openItems.filter(it=>capIsBacklog(it,thisYear)),[openItems,thisYear]);
  const totalAcres=useMemo(()=>parks.reduce((s,p)=>s+(parseFloat(p.acres)||0),0),[parks]);
  const totalSqft=useMemo(()=>facilities.reduce((s,f)=>s+(parseFloat(f.sqft)||0),0),[facilities]);
  const replValue=useMemo(()=>openItems.reduce((s,it)=>s+(parseFloat(it.repl_cost)||0),0)*soft,[openItems,soft]);
  const backlog=useMemo(()=>backlogItems.reduce((s,it)=>s+(parseFloat(it.repl_cost)||0),0)*soft,[backlogItems,soft]);
  const requirement=useMemo(()=>openItems.reduce((s,it)=>s+((parseFloat(it.repl_cost)||0)/(it.useful_life>0?it.useful_life:25)),0)*soft,[openItems,soft]);
  const histFYs=useMemo(()=>[...new Set(history.map(h=>h.fy))].sort(),[history]);
  const renewalSpend=useMemo(()=>history.filter(h=>!h.new_construction&&h.fy!==curFY).reduce((s,h)=>s+(parseFloat(h.total)||0),0),[history,curFY]);
  const renewalYears=useMemo(()=>Math.max(1,histFYs.filter(f=>f!==curFY).length),[histFYs,curFY]);
  const renewalPerYear=renewalSpend/renewalYears;
  const newConstruction=useMemo(()=>history.filter(h=>h.new_construction).reduce((s,h)=>s+(parseFloat(h.total)||0),0),[history]);
  const pci=replValue>0?backlog/replValue:null;
  const adaOpen=useMemo(()=>ada.reduce((s,r)=>s+(r.remaining||0),0),[ada]);
  const adaCost=useMemo(()=>ada.reduce((s,r)=>s+(parseFloat(r.remaining_cost)||0),0),[ada]);
  const staleCount=useMemo(()=>openItems.filter(it=>capStale(it,thisYear)).length,[openItems,thisYear]);
  const itemsFor=useCallback(a=>items.filter(it=>a.kind==="park"?(it.location===a.name&&!it.facility):(it.facility===a.name||(it.facility&&it.facility.replace(/ Facility$/,"")===a.name.replace(/ Facility$/,"")))),[items]);
  const pciFor=useCallback(a=>{const its=itemsFor(a).filter(capOpen);const rv=its.reduce((s,it)=>s+(parseFloat(it.repl_cost)||0),0);if(rv<=0)return null;const bl=its.filter(it=>capIsBacklog(it,thisYear)).reduce((s,it)=>s+(parseFloat(it.repl_cost)||0),0);return bl/rv;},[itemsFor,thisYear]);

  async function saveItem(id, patch){
    const {error}=await db.from("cap_items").update({...patch,updated_by:staffName,updated_at:new Date().toISOString()}).eq("id",id);
    if(error){flash("Could not save: "+error.message);return false;}
    setItems(prev=>prev.map(it=>it.id===id?{...it,...patch}:it)); return true;
  }
  async function saveAsset(name, patch){
    const {error}=await db.from("cap_assets").update({...patch,updated_at:new Date().toISOString()}).eq("name",name);
    if(error){flash("Could not save: "+error.message);return false;}
    setAssets(prev=>prev.map(a=>a.name===name?{...a,...patch}:a)); return true;
  }
  async function addItem(row){
    const {data,error}=await db.from("cap_items").insert({...row,status:"open",updated_by:staffName}).select().single();
    if(error){flash("Could not add: "+error.message);return;}
    setItems(prev=>[...prev,data]); flash("Added");
  }
  async function addHistory(row){
    const {data,error}=await db.from("cap_history").insert({...row,source:"manual",created_by:staffName}).select().single();
    if(error){flash("Could not add: "+error.message);return;}
    setHistory(prev=>[...prev,data]); flash("Added");
  }
  async function updateHistory(id, patch){
    const {error}=await db.from("cap_history").update(patch).eq("id",id);
    if(error){flash("Could not save: "+error.message);return;}
    setHistory(prev=>prev.map(h=>h.id===id?{...h,...patch}:h));
  }
  async function deleteHistory(id){
    const {error}=await db.from("cap_history").delete().eq("id",id);
    if(error){flash("Could not delete: "+error.message);return;}
    setHistory(prev=>prev.filter(h=>h.id!==id));
  }
  async function saveConfig(key, value){
    const {error}=await db.from("cap_config").upsert({key,value,updated_by:staffName,updated_at:new Date().toISOString()},{onConflict:"key"});
    if(error){flash("Could not save: "+error.message);return false;}
    setCfg(prev=>({...prev,[key]:value})); flash("Saved"); return true;
  }

  const subTabs=[["overview","Overview"],["assets","Parks & Facilities"],["hotlist","Hot List"],["fleet","Fleet"],["history","Capital History"],["framework","Framework & Rules"],["acre","Cost per Acre"],["ada","ADA Plan"],["review","Annual Review"]];
  const shared={db,thisYear,curFY,weights,rules,esc,soft,cfg,parks,facilities,scored,byName,parkScore,items,openItems,backlogItems,rooms,history,ada,assessment,issues,maintSites,itemsFor,pciFor,replValue,backlog,requirement,renewalPerYear,renewalYears,newConstruction,pci,adaOpen,adaCost,staleCount,totalAcres,totalSqft,saveItem,saveAsset,addItem,addHistory,updateHistory,deleteHistory,saveConfig,flash,staffName,selected,setSelected,goto:(v,sel)=>{setView(v);if(sel!==undefined)setSelected(sel);}};

  if(!loaded) return <div className="p-6 text-sm" style={{color:"#A09080"}}>Loading capital data…</div>;
  return (
    <div className="p-4 space-y-4">
      <div className="rounded p-4 text-white" style={{background:"#5C462B"}}>
        <div className="text-xs font-bold uppercase tracking-widest mb-0.5" style={{color:"rgba(255,255,255,0.6)"}}>Manager view</div>
        <div className="text-lg font-black">Capital</div>
        <div className="text-xs mt-1 max-w-3xl" style={{color:"rgba(255,255,255,0.75)"}}>
          Every park, building, amenity and vehicle the district owns: condition, replacement cost, risk, what it would take to keep up, and what order to do it in.  Nothing here is visible to staff.
        </div>
      </div>
      {err&&<div className="rounded p-3 text-sm" style={{background:"#FBE3DA",color:"#9A3A12"}}>{err}</div>}
      {msg&&<div className="rounded p-2 text-xs font-bold" style={{background:"#EEF5E0",color:"#4A6B00"}}>{msg}</div>}
      <div className="flex gap-1 flex-wrap">
        {subTabs.map(([id,label])=>(
          <button key={id} onClick={()=>setView(id)} className="text-xs font-bold px-3 py-1.5 rounded" style={view===id?{background:"#00A9CE",color:"#fff"}:capBtn(false)}>{label}</button>
        ))}
      </div>
      {view==="overview"&&<CapOverview {...shared}/>}
      {view==="assets"&&<CapAssets {...shared}/>}
      {view==="hotlist"&&<CapHotList {...shared}/>}
      {view==="fleet"&&<CapFleet {...shared}/>}
      {view==="history"&&<CapHistory {...shared}/>}
      {view==="framework"&&<CapFramework {...shared}/>}
      {view==="acre"&&<CapPerAcre {...shared}/>}
      {view==="ada"&&<CapAda {...shared}/>}
      {view==="review"&&<CapReview {...shared}/>}
    </div>
  );
}

function CapOverview(P){
  const {thisYear,curFY,esc,cfg,openItems,backlogItems,parks,facilities,history,replValue,backlog,requirement,renewalPerYear,renewalYears,newConstruction,pci,adaOpen,adaCost,staleCount,totalAcres,totalSqft,rules,goto,scored,parkScore,pciFor,ada}=P;
  const [budget,setBudget]=useState(Math.round(renewalPerYear/10000)*10000||500000);
  const band=capPciBand(pci);
  const target=cfg.pci_target/100;
  const toTarget=pci!==null&&pci>target?backlog-target*replValue:0;
  const p01=openItems.filter(it=>it.priority===0||it.priority===1);
  const highRisk=openItems.filter(it=>capRisk(it,thisYear,rules)>=10);
  const years=Array.from({length:10},(_,i)=>thisYear+i);
  const due=years.map(y=>{const rows=openItems.filter(it=>{const e=capEffYear(it,thisYear);return e!==null&&(e===y||(y===thisYear&&e<thisYear));});return {y,count:rows.length,cost:rows.reduce((s,it)=>s+capFuture(it,thisYear,esc),0)*P.soft};});
  const dmax=Math.max(1,...due.map(f=>f.cost));
  // funding model: backlog carried forward at a given budget
  function model(b){let carry=0;return due.map((d,i)=>{const need=carry*(1+esc)+d.cost;carry=Math.max(0,need-b*Math.pow(1+esc,i));return carry;});}
  const atBudget=model(budget), atRequired=model(requirement);
  const mmax=Math.max(1,...atBudget,...atRequired);
  const fys=[...new Set(history.map(h=>h.fy))].sort();
  const histByFY=fys.map(fy=>({fy,renew:history.filter(h=>h.fy===fy&&!h.new_construction).reduce((s,h)=>s+(parseFloat(h.total)||0),0),newc:history.filter(h=>h.fy===fy&&h.new_construction).reduce((s,h)=>s+(parseFloat(h.total)||0),0)}));
  const hmax=Math.max(1,...histByFY.map(h=>h.renew+h.newc));
  function printSummary(){
    const esc_=s=>String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;");
    const top=[...openItems].sort((a,b)=>capRisk(b,thisYear,rules)-capRisk(a,thisYear,rules)||(parseFloat(b.repl_cost)||0)-(parseFloat(a.repl_cost)||0)).slice(0,12);
    const parkRows=parks.filter(p=>pciFor(p)!==null).map(p=>({p,pci:pciFor(p),score:parkScore(scored.find(s=>s.name===p.name))})).sort((a,b)=>b.pci-a.pci);
    const html=`<!doctype html><html><head><meta charset="utf-8"><title>State of our Assets · FY ${curFY}</title><style>body{font-family:Arial,sans-serif;color:#222;margin:32px;font-size:12px}h1{font-size:22px;margin:0 0 4px}h2{font-size:14px;margin:22px 0 6px;color:#5C462B;border-bottom:2px solid #5C462B;padding-bottom:3px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left}th{background:#f3efe8;font-size:11px;text-transform:uppercase}td.r,th.r{text-align:right;font-family:monospace}.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:10px}.tile{border:1px solid #ddd;border-radius:6px;padding:8px}.tile b{display:block;font-size:18px}.sub{color:#777;font-size:11px}@media print{button{display:none}}</style></head><body>
<h1>State of our Assets</h1><div class="sub">${DISTRICT_CONFIG.name||"Buffalo Grove Park District"} · Fiscal year ${curFY} · prepared ${new Date().toLocaleDateString()}</div>
<div class="tiles">
<div class="tile"><span class="sub">Replacement value</span><b>${capMoneyK(replValue)}</b><span class="sub">${openItems.length} assets, ${parks.length} parks, ${facilities.length} facilities</span></div>
<div class="tile"><span class="sub">Backlog</span><b>${capMoneyK(backlog)}</b><span class="sub">${backlogItems.length} assets past due or in poor condition</span></div>
<div class="tile"><span class="sub">Condition index</span><b>${pci===null?"—":(pci*100).toFixed(0)+"%"} · ${band.t}</b><span class="sub">target ${cfg.pci_target}%.  ${toTarget>0?capMoneyK(toTarget)+" to reach it":"at or under target"}</span></div>
<div class="tile"><span class="sub">Annual requirement vs renewal spend</span><b>${capMoneyK(requirement)} vs ${capMoneyK(renewalPerYear)}</b><span class="sub">${requirement>0?Math.round(renewalPerYear/requirement*100):0}% of what keeping up would take</span></div>
</div>
<h2>What the numbers mean</h2><p>Replacement value is the cost today to replace every asset in the inventory.  Backlog is the part already past its replacement year or rated poor or critical.  The condition index is backlog divided by replacement value; under 20% is good, 21 to 29% fair, 30% and up poor.  The annual requirement is each asset's cost divided by its useful life, the amount that would have to be spent every year to stay even.  Renewal spend is the ten year average on existing assets, with new construction (${capMoneyK(newConstruction)}) counted separately.</p>
<h2>Highest risk assets</h2><table><tr><th>Asset</th><th>Location</th><th>Condition</th><th>Criticality</th><th class="r">Risk</th><th class="r">Replace by</th><th class="r">Cost today</th></tr>${top.map(it=>`<tr><td>${esc_(it.name)}</td><td>${esc_(it.facility||it.location)}</td><td>${capCondFactor(it,thisYear)}${it.condition?"":" (by age)"}</td><td>${CAP_CRIT[capCritClass(it,rules)].label}</td><td class="r">${capRisk(it,thisYear,rules)}</td><td class="r">${capEffYear(it,thisYear)||""}</td><td class="r">${capMoney(it.repl_cost)}</td></tr>`).join("")}</table>
<h2>Condition index by park</h2><table><tr><th>Park</th><th class="r">Index</th><th>Band</th><th class="r">Framework score</th></tr>${parkRows.map(r=>`<tr><td>${esc_(r.p.name)}</td><td class="r">${(r.pci*100).toFixed(0)}%</td><td>${capPciBand(r.pci).t}</td><td class="r">${r.score===null?"":r.score.toFixed(2)}</td></tr>`).join("")}</table>
<h2>Capital spending by year</h2><table><tr><th>FY</th><th class="r">Renewal</th><th class="r">New construction</th></tr>${histByFY.map(h=>`<tr><td>${h.fy}</td><td class="r">${capMoney(h.renew)}</td><td class="r">${capMoney(h.newc)}</td></tr>`).join("")}</table>
<h2>ADA transition plan</h2><p>${adaOpen.toLocaleString()} barriers open across ${ada.length} locations, ${capMoneyK(adaCost)} estimated to finish.</p>
<p class="sub">Assets with no condition rating in the last three years: ${staleCount}.  Figures from the Capital tab of the ${DISTRICT_CONFIG.reportPrefix||"BGPD"} cost recovery app.</p>
<button onclick="window.print()">Print</button></body></html>`;
    const w=window.open("","_blank");if(!w)return;w.document.write(html);w.document.close();
  }
  return (<div className="space-y-4">
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <CapTile label="Condition index" value={pci===null?"—":`${(pci*100).toFixed(0)}% · ${band.t}`} sub={pci===null?"":toTarget>0?`${capMoneyK(toTarget)} to reach the ${cfg.pci_target}% target`:`at or under the ${cfg.pci_target}% target`} color={band.c}/>
      <CapTile label="Backlog" value={capMoneyK(backlog)} sub={`${backlogItems.length} assets past due or rated poor`} color="#E35205" onClick={()=>goto("hotlist")}/>
      <CapTile label="Replacement value" value={capMoneyK(replValue)} sub={`${openItems.length} assets${P.soft>1?`, incl. ${Math.round((P.soft-1)*100)}% soft costs`:""}`} color="#00A9CE"/>
      <CapTile label="Keeping up would take" value={`${capMoneyK(requirement)}/yr`} sub={`${replValue>0?(requirement/replValue*100).toFixed(1):0}% of replacement value a year`} color="#5C462B"/>
      <CapTile label="Renewal spend, ten year average" value={`${capMoneyK(renewalPerYear)}/yr`} sub={`${requirement>0?Math.round(renewalPerYear/requirement*100):0}% of the requirement · new construction kept separate (${capMoneyK(newConstruction)})`} color={renewalPerYear>=requirement?"#4A6B00":"#8A5E00"}/>
      <CapTile label="High risk assets" value={String(highRisk.length)} sub={`risk 10 or more · ${p01.length} at priority 0 or 1`} color="#9A3A12" onClick={()=>goto("hotlist")}/>
      <CapTile label="Open ADA barriers" value={adaOpen.toLocaleString()} sub={`${capMoneyK(adaCost)} remaining`} onClick={()=>goto("ada")}/>
      <CapTile label="Condition not rated in 3 yrs" value={String(staleCount)} sub={`of ${openItems.length} · ${parks.length} parks, ${capNum(totalAcres)} acres · ${facilities.length} facilities, ${capNum(totalSqft)} sf`} color={staleCount>0?"#8A5E00":"#4A6B00"} onClick={()=>goto("review")}/>
    </div>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="rounded p-4" style={capCard}>
        <div className="text-sm font-bold mb-1" style={{color:"#3d2b1a"}}>What comes due, next ten years</div>
        <div className="text-xs mb-3" style={{color:"#8A7A6A"}}>By effective replacement year (age, overridden by condition).  Past due stacked into {thisYear} at today's cost; later years escalated at {(esc*100).toFixed(0)}%.</div>
        {due.map(f=>(
          <div key={f.y} className="flex items-center gap-2 text-xs mb-1">
            <div style={{width:38,color:"#5C462B",fontWeight:700}}>{f.y}</div>
            <div style={{flex:1,background:"#F3EFE8",height:14,borderRadius:3}}><div style={{width:`${Math.max(1,f.cost/dmax*100)}%`,background:f.y===thisYear?"#E35205":"#00A9CE",height:14,borderRadius:3}}/></div>
            <div style={{width:70,textAlign:"right",fontFamily:"monospace"}}>{capMoneyK(f.cost)}</div>
            <div style={{width:40,textAlign:"right",color:"#A09080"}}>{f.count}</div>
          </div>
        ))}
      </div>
      <div className="rounded p-4" style={capCard}>
        <div className="text-sm font-bold mb-1" style={{color:"#3d2b1a"}}>What was spent, by fiscal year</div>
        <div className="text-xs mb-3" style={{color:"#8A7A6A"}}>Teal is renewal of existing assets; grey is new construction.  Facilities from the planner's table plus Fitness Center equipment; parks projects are not in this table yet.</div>
        {histByFY.map(h=>(
          <div key={h.fy} className="flex items-center gap-2 text-xs mb-1">
            <div style={{width:38,color:"#5C462B",fontWeight:700}}>{h.fy}</div>
            <div style={{flex:1,background:"#F3EFE8",height:14,borderRadius:3,display:"flex"}}><div style={{width:`${h.renew/hmax*100}%`,background:"#84BD00",height:14,borderRadius:"3px 0 0 3px"}}/><div style={{width:`${h.newc/hmax*100}%`,background:"#C9C2B6",height:14}}/></div>
            <div style={{width:70,textAlign:"right",fontFamily:"monospace"}}>{capMoneyK(h.renew)}</div>
            <div style={{width:60,textAlign:"right",fontFamily:"monospace",color:"#A09080"}}>{h.newc?capMoneyK(h.newc):""}</div>
          </div>
        ))}
        <div className="flex gap-2 mt-2">
          <button onClick={()=>goto("history")} className="text-xs font-bold" style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer"}}>Open capital history →</button>
        </div>
      </div>
    </div>
    <div className="rounded p-4" style={capCard}>
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <div className="text-sm font-bold" style={{color:"#3d2b1a"}}>Funding model: what happens to the backlog at a given budget</div>
          <div className="text-xs" style={{color:"#8A7A6A"}}>Each year adds what comes due; the budget pays it down; what is left carries forward and inflates at {(esc*100).toFixed(0)}%.  Orange is your budget, teal is the full requirement.</div>
        </div>
        <label className="text-xs font-bold" style={{color:"#5C462B"}}>Annual capital budget<input type="number" step="50000" value={budget} onChange={e=>setBudget(parseFloat(e.target.value)||0)} className="text-xs rounded px-2 py-1.5 ml-2 font-normal" style={{...capInput,width:130}}/></label>
      </div>
      <div className="mt-3">
        {years.map((y,i)=>(
          <div key={y} className="flex items-center gap-2 text-xs mb-1">
            <div style={{width:38,color:"#5C462B",fontWeight:700}}>{y}</div>
            <div style={{flex:1}}>
              <div style={{background:"#F3EFE8",height:9,borderRadius:3,marginBottom:2}}><div style={{width:`${Math.max(0.5,atBudget[i]/mmax*100)}%`,background:"#E35205",height:9,borderRadius:3}}/></div>
              <div style={{background:"#F3EFE8",height:9,borderRadius:3}}><div style={{width:`${Math.max(0.5,atRequired[i]/mmax*100)}%`,background:"#00A9CE",height:9,borderRadius:3}}/></div>
            </div>
            <div style={{width:80,textAlign:"right",fontFamily:"monospace",color:"#E35205"}}>{capMoneyK(atBudget[i])}</div>
            <div style={{width:80,textAlign:"right",fontFamily:"monospace",color:"#007A99"}}>{capMoneyK(atRequired[i])}</div>
          </div>
        ))}
        <div className="text-xs mt-2" style={{color:"#6B5744"}}>At {capMoney(budget)} a year the backlog in {thisYear+9} is <b>{capMoneyK(atBudget[9])}</b>.  At the full requirement ({capMoneyK(requirement)} a year) it is <b>{capMoneyK(atRequired[9])}</b>.  The requirement is the sum of every asset's replacement cost divided by its useful life, the reserve study method.</div>
      </div>
    </div>
    <div className="flex items-center justify-between gap-3 flex-wrap rounded p-3" style={capCard}>
      <div className="text-xs" style={{color:"#6B5744"}}><b style={{color:"#3d2b1a"}}>Board summary.</b>  A plain language State of our Assets page: value, backlog, condition index, requirement versus spend, highest risk assets, condition by park, spending by year, ADA.  Finance officers recommend one at least every three years; this one takes a click.</div>
      <button onClick={printSummary} className="text-xs font-bold px-3 py-1.5 rounded text-white shrink-0" style={{background:"#5C462B"}}>🖨 State of our Assets</button>
    </div>
  </div>);
}

function CapAssets(P){
  const {parks,facilities,scored,parkScore,itemsFor,pciFor,thisYear,rules,selected,setSelected,ada}=P;
  const [kind,setKind]=useState("park");
  const [cls,setCls]=useState("all");
  const [sort,setSort]=useState({key:"score",dir:1});
  const [q,setQ]=useState("");
  const classes=[...new Set(parks.map(p=>p.classification).filter(Boolean))];
  const list=(kind==="park"?parks:facilities).filter(a=>cls==="all"||a.classification===cls).filter(a=>!q||a.name.toLowerCase().includes(q.toLowerCase()));
  const costFor=a=>itemsFor(a).filter(capOpen).reduce((s,it)=>s+(parseFloat(it.repl_cost)||0),0);
  const dueFor=a=>itemsFor(a).filter(it=>capIsBacklog(it,thisYear)).length;
  const riskFor=a=>Math.max(0,...itemsFor(a).filter(capOpen).map(it=>capRisk(it,thisYear,rules)));
  const score=a=>parkScore(scored.find(s=>s.name===a.name));
  const sorted=[...list].sort((x,y)=>{
    const g=a=>{switch(sort.key){case"name":return a.name;case"class":return a.classification||"";case"acres":return parseFloat(a.acres)||0;case"sqft":return parseFloat(a.sqft)||0;case"visits":return a.visits_2024||0;case"pop":return a.service_pop||0;case"ada":return a.ada_open||0;case"score":{const s=score(a);return s===null?99:s;}case"cost":return costFor(a);case"due":return dueFor(a);case"pci":return pciFor(a)??-1;case"risk":return riskFor(a);case"built":return a.year_built||0;default:return a.name;}};
    const A=g(x),B=g(y); return (A<B?-1:A>B?1:0)*sort.dir;
  });
  const th=(key,label,right)=><CapTh right={right} onClick={()=>setSort(s=>({key,dir:s.key===key?-s.dir:(key==="name"||key==="class"||key==="score"?1:-1)}))} active={sort.key===key} dir={sort.dir}>{label}</CapTh>;
  const sel=selected?[...parks,...facilities].find(a=>a.name===selected):null;
  if(sel) return <CapAssetDetail {...P} a={sel} open={setSelected} onBack={()=>setSelected(null)}/>;
  return (<div className="space-y-3">
    <div className="flex items-center gap-2 flex-wrap">
      <div className="flex gap-1">
        {[["park","Parks"],["facility","Facilities"]].map(([k,l])=><button key={k} onClick={()=>{setKind(k);setSort({key:k==="park"?"score":"sqft",dir:k==="park"?1:-1});}} className="text-xs font-bold px-3 py-1.5 rounded" style={kind===k?{background:"#5C462B",color:"#fff"}:capBtn(false)}>{l}</button>)}
      </div>
      {kind==="park"&&<select value={cls} onChange={e=>setCls(e.target.value)} className="text-xs rounded px-2 py-1.5" style={capInput}><option value="all">All classifications</option>{classes.map(c=><option key={c} value={c}>{c}</option>)}</select>}
      <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search" className="text-xs rounded px-2 py-1.5" style={{...capInput,width:160}}/>
      <div className="text-xs" style={{color:"#8A7A6A"}}>{sorted.length} shown.  Click a name for its assets, condition, history and ADA items.</div>
    </div>
    <div className="rounded overflow-hidden" style={capCard}>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:"13px"}}>
        <thead><tr style={capThead}>
          {th("name","Name")}{kind==="park"?th("class","Class"):th("built","Built")}{kind==="park"?th("acres","Acres",true):th("sqft","Sq ft",true)}{kind==="park"&&th("visits","Visits 2024",true)}{th("ada","ADA open",true)}{kind==="park"&&th("score","Score",true)}{th("pci","Cond. index",true)}{th("risk","Top risk",true)}{th("due","Backlog",true)}{th("cost","Replace value",true)}
        </tr></thead>
        <tbody>
          {sorted.map(a=>{const s=score(a);const pc=pciFor(a);const pb=capPciBand(pc);const rk=riskFor(a);return (
            <tr key={a.name} style={{borderTop:"1px solid rgba(92,70,43,0.08)"}}>
              <td style={capTd(false,{fontWeight:600})}><button onClick={()=>setSelected(a.name)} style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer",fontWeight:600,textAlign:"left"}}>{a.name}</button>{a.code&&<span className="text-xs ml-1" style={{color:"#A09080"}}>{a.code}</span>}</td>
              <td style={capTd(false,{color:"#6B5744"})}>{kind==="park"?(a.classification||"—").replace(/ Parks?$/,"").replace(" / Detention / Retention Areas",""):(a.year_built||"—")}</td>
              <td style={capTd(true)}>{kind==="park"?capNum(a.acres):capNum(a.sqft)}</td>
              {kind==="park"&&<td style={capTd(true)}>{a.visits_2024?a.visits_2024.toLocaleString():"—"}</td>}
              <td style={capTd(true)}>{a.ada_open??(ada.find(r=>r.location===a.name)?.remaining??"—")}</td>
              {kind==="park"&&<td style={capTd(true,{fontWeight:700,color:s===null?"#A09080":s<1.8?"#E35205":s<2.3?"#8A5E00":"#4A6B00"})}>{s===null?"—":s.toFixed(2)}</td>}
              <td style={capTd(true,{color:pb.c,fontWeight:700})}>{pc===null?"—":`${(pc*100).toFixed(0)}%`}</td>
              <td style={capTd(true,{color:rk?capRiskColor(rk):"#A09080",fontWeight:700})}>{rk||"—"}</td>
              <td style={capTd(true,{color:dueFor(a)>0?"#E35205":undefined,fontWeight:dueFor(a)>0?700:400})}>{dueFor(a)||"—"}</td>
              <td style={capTd(true)}>{capMoneyK(costFor(a))}</td>
            </tr>);})}
        </tbody>
      </table>
    </div>
    <div className="text-xs" style={{color:"#8A7A6A"}}>Score is the framework's weighted score with today's weights; lower means more need.  Condition index is backlog ÷ replacement value for the assets at that site (good ≤20%, fair 21 to 29%, poor ≥30%).  Top risk is the highest asset risk score at the site (condition 1 to 5 × criticality 1 to 3, max 15).</div>
  </div>);
}

function CapCondSelect({it,save,scale,thisYear,staffName,compact}){
  const stale=capStale(it,thisYear);
  return (<span className="inline-flex items-center gap-1">
    <select value={it.condition??""} onChange={e=>{const v=e.target.value===""?null:parseInt(e.target.value);save(it.id,{condition:v,condition_date:v?new Date().toISOString().slice(0,10):it.condition_date,condition_by:v?staffName:it.condition_by});}} className="text-xs rounded px-1 py-0.5 font-bold" style={{background:it.condition?"#F8F6F2":"#FFF4DC",color:it.condition?capCondColor(it.condition):"#8A5E00",border:"1px solid rgba(92,70,43,0.2)"}} title={it.condition?`${scale.find(s=>s.v===it.condition)?.label||""}: rated ${it.condition_date||""}${it.condition_by?" by "+it.condition_by:""}`:"Not rated.  Showing the age based estimate until someone rates it."}>
      <option value="">{compact?`~${capCondFactor(it,thisYear)}`:`Not rated (~${capCondFactor(it,thisYear)} by age)`}</option>
      {scale.map(s=><option key={s.v} value={s.v}>{s.v} · {s.label}</option>)}
    </select>
    {it.condition&&stale&&<span title="Rated more than three years ago" className="text-xs" style={{color:"#8A5E00"}}>⏱</span>}
  </span>);
}

function CapItemEditor({it,save,thisYear,rules,cfg,staffName,maintSites,onClose}){
  const [d,setD]=useState({op_impact:it.op_impact??"",removal_reason:it.removal_reason||"",photo_url:it.photo_url||"",finance_asset_id:it.finance_asset_id||"",notes:it.notes||"",one_for_one:it.one_for_one||"",condition_date:it.condition_date||"",condition_by:it.condition_by||"",mileage:it.mileage??"",annual_repair_cost:it.annual_repair_cost??"",downtime_days:it.downtime_days??"",useful_life:it.useful_life??"",repl_cost:it.repl_cost??"",install_year:it.install_year??""});
  const f=(k,label,type="text",w=150,ph="")=>(<label className="text-xs" style={{color:"#5C462B"}}><div className="font-bold">{label}</div><input type={type} value={d[k]} placeholder={ph} onChange={e=>setD(x=>({...x,[k]:e.target.value}))} className="text-xs rounded px-2 py-1 font-normal" style={{...capInput,width:w}}/></label>);
  const cls=capCritClass(it,rules);
  async function commit(){
    const num=v=>v===""||v===null?null:parseFloat(v);
    const ok=await save(it.id,{op_impact:num(d.op_impact),removal_reason:d.removal_reason||null,photo_url:d.photo_url||null,finance_asset_id:d.finance_asset_id||null,notes:d.notes||null,one_for_one:d.one_for_one||null,condition_date:d.condition_date||null,condition_by:d.condition_by||null,mileage:num(d.mileage),annual_repair_cost:num(d.annual_repair_cost),downtime_days:num(d.downtime_days),useful_life:d.useful_life===""?null:parseInt(d.useful_life),repl_cost:num(d.repl_cost),install_year:d.install_year===""?null:parseInt(d.install_year)});
    if(ok&&onClose)onClose();
  }
  return (<div className="rounded p-3 space-y-2" style={{background:"#FBFAF7",border:"1px solid rgba(92,70,43,0.15)"}}>
    <div className="text-xs" style={{color:"#6B5744"}}><b style={{color:"#3d2b1a"}}>{it.name}</b> · {it.facility||it.location} · criticality: <span style={{color:CAP_CRIT[cls].color,fontWeight:700}}>{CAP_CRIT[cls].label}</span> · risk {capRisk(it,thisYear,rules)} · effective replacement year {capEffYear(it,thisYear)||"—"}{it.condition?"":" (age based; rate the condition to refine it)"}</div>
    <div className="flex gap-3 flex-wrap items-end">
      {f("install_year","Installed","number",80)}{f("useful_life","Useful life (yrs)","number",80)}{f("repl_cost","Replacement cost today","number",130)}
      {f("condition_date","Condition rated on","date",140)}{f("condition_by","Rated by","text",140)}
      {f("op_impact","Operating impact ($/yr, + or −)","number",150,"e.g. -4000 if removed")}
      {f("one_for_one","One for one: what comes out","text",220)}
      {f("finance_asset_id","Finance asset ID","text",120)}
      {f("photo_url","Photo link","text",220,"paste a SharePoint or Drive link")}
      {it.item_type==="vehicle"&&f("mileage","Mileage / hours","number",110)}{it.item_type==="vehicle"&&f("annual_repair_cost","Repairs last 12 mo ($)","number",130)}{it.item_type==="vehicle"&&f("downtime_days","Downtime days / yr","number",110)}
    </div>
    {(it.status==="removed"||d.removal_reason)&&<label className="text-xs block" style={{color:"#5C462B"}}><div className="font-bold">Removal reason (required when status is Removed)</div><input value={d.removal_reason} onChange={e=>setD(x=>({...x,removal_reason:e.target.value}))} placeholder="e.g. 200 visits a year by Placer; money moved to Willow Stream playground" className="text-xs rounded px-2 py-1 w-full font-normal" style={capInput}/></label>}
    <label className="text-xs block" style={{color:"#5C462B"}}><div className="font-bold">Notes</div><textarea value={d.notes} onChange={e=>setD(x=>({...x,notes:e.target.value}))} className="text-xs rounded p-2 w-full font-normal" style={{...capInput,minHeight:44}}/></label>
    <div className="flex gap-2"><button onClick={commit} className="text-xs font-bold px-3 py-1.5 rounded" style={capBtn(true)}>Save</button>{onClose&&<button onClick={onClose} className="text-xs font-bold px-3 py-1.5 rounded" style={capBtn(false)}>Close</button>}{it.photo_url&&<a href={it.photo_url} target="_blank" rel="noreferrer" className="text-xs font-bold px-3 py-1.5" style={{color:"#007A99"}}>Open photo ↗</a>}</div>
  </div>);
}

function CapAssetDetail(P){
  const {a,itemsFor,rooms,history,ada,assessment,weights,thisYear,rules,cfg,onBack,saveAsset,saveItem,facilities,open,scored,issues,maintSites,staffName,pciFor}=P;
  const [edit,setEdit]=useState(false);
  const [editing,setEditing]=useState(null);
  const sa=scored.find(s=>s.name===a.name)||a;
  const [scores,setScores]=useState(()=>Object.fromEntries(CIF_CATS.filter(c=>!c.computed).map(c=>[c.field,sa[c.field]??""])));
  const [notes,setNotes]=useState(a.notes||"");
  const its=itemsFor(a);
  const openIt=its.filter(capOpen);
  const cost=openIt.reduce((s,it)=>s+(parseFloat(it.repl_cost)||0),0);
  const myHist=history.filter(h=>a.kind==="park"?h.location===a.name:h.facility===a.name);
  const histTotal=myHist.reduce((s,h)=>s+(parseFloat(h.total)||0),0);
  const myAda=ada.find(r=>r.location===a.name);
  const myAssess=assessment.filter(r=>r.facility===a.name);
  const myFac=facilities.filter(f=>f.park===a.name);
  const s=capWeightedScore(sa,weights);
  const pc=pciFor(a), pb=capPciBand(pc);
  const amen=a.amenities&&typeof a.amenities==="object"?Object.entries(a.amenities):[];
  const fact=(l,v)=>v===null||v===undefined||v===""?null:<div key={l}><div className="text-xs uppercase font-bold" style={{color:"#A09080"}}>{l}</div><div className="text-sm" style={{color:"#3d2b1a"}}>{v}</div></div>;
  const since=new Date();since.setFullYear(since.getFullYear()-3);
  const myIssues=a.maint_asset_id?issues.filter(i=>String(i.asset_id)===String(a.maint_asset_id)&&new Date(i.created_at)>=since):[];
  const repairCost=myIssues.reduce((s,i)=>s+(parseFloat(i.labor_cost)||0)+(parseFloat(i.total_parts_cost)||0),0);
  async function saveScores(){
    const patch={};CIF_CATS.filter(c=>!c.computed).forEach(c=>{patch[c.field]=scores[c.field]===""?null:parseFloat(scores[c.field]);});
    patch.notes=notes;
    const tot=CIF_CATS.filter(c=>!c.computed&&!c.manual).reduce((t,c)=>t+(patch[c.field]||0),0); patch.score_total=tot;
    patch.score_weighted=capWeightedScore({...sa,...patch},weights);
    if(await saveAsset(a.name,patch)) setEdit(false);
  }
  const previewSrc=edit?{...sa,...Object.fromEntries(CIF_CATS.filter(c=>!c.computed).map(c=>[c.field,scores[c.field]===""?null:parseFloat(scores[c.field])]))}:sa;
  return (<div className="space-y-3">
    <button onClick={onBack} className="text-xs font-bold" style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer"}}>← Back to list</button>
    <div className="rounded p-4" style={capCard}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="text-xs uppercase font-bold tracking-wide" style={{color:"#8A7A6A"}}>{a.kind==="park"?(a.classification||"Park"):"Facility"}{a.code?` · ${a.code}`:""}</div>
          <div className="text-xl font-black" style={{color:"#3d2b1a"}}>{a.name}</div>
          {a.address&&<div className="text-xs" style={{color:"#8A7A6A"}}>{a.address}</div>}
          {a.park&&<div className="text-xs" style={{color:"#8A7A6A"}}>In <button onClick={()=>open(a.park)} style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer"}}>{a.park}</button></div>}
        </div>
        <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
          <CapTile label="Open assets" value={String(openIt.length)} sub={`${capMoneyK(cost)} to replace`}/>
          <CapTile label="Condition index" value={pc===null?"—":`${(pc*100).toFixed(0)}%`} sub={pb.t} color={pb.c}/>
          <CapTile label="Spent since 16-17" value={capMoneyK(histTotal)} sub={sa._years_since!==null&&sa._years_since!==undefined?`last investment ${sa._years_since} yr ago`:"no record"} color="#4A6B00"/>
          <CapTile label={a.kind==="park"?"Framework score":"ADA open"} value={a.kind==="park"?(s===null?"—":s.toFixed(2)):String(myAda?.remaining??"—")} sub={a.kind==="park"?"lower = more need":(myAda?capMoneyK(myAda.remaining_cost)+" remaining":"")} color="#00A9CE"/>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 mt-4 sm:grid-cols-4">
        {a.kind==="park"?[fact("Acres",capNum(a.acres)),fact("Trail / path",a.trail_lf?`${capNum(a.trail_lf)} lf`:null),fact("Amenities",a.amenity_count),fact("County",a.county),fact("Population served",a.service_pop?.toLocaleString()),fact("Visits 2024",a.visits_2024?.toLocaleString()),fact("Visits 2023",a.visits_2023?.toLocaleString()),fact("Playground visits 2024",a.pg_visits_2024?.toLocaleString()),fact("Owned",a.owned),fact("Bathrooms",a.bathrooms),fact("Parking",a.parking),fact("School adjacent",a.school_adjacent),fact("OSLAD",a.oslad),fact("Future OSLAD",a.oslad_future),fact("Playground installed",a.playground_installed),fact("Major road",a.major_road)]
          :[fact("Square feet",capNum(a.sqft)),fact("Year built",a.year_built),fact("Purchased",a.year_purchased),fact("Last renovated",a.last_renovated),fact("County",a.county),fact("Staffed full time",a.staffed_full_time?"Yes":"No"),fact("Seasonal",a.seasonal?"Yes":"No")]}
      </div>
      {a.comments&&<div className="text-xs mt-3 italic" style={{color:"#6B5744"}}>{a.comments}</div>}
      {amen.length>0&&<div className="mt-3 flex gap-1 flex-wrap">{amen.map(([k,v])=><span key={k} className="text-xs px-2 py-0.5 rounded" style={{background:"#F3EFE8",color:"#5C462B"}}>{k}{v!==1?` × ${v}`:""}</span>)}</div>}
      {myFac.length>0&&<div className="text-xs mt-3" style={{color:"#6B5744"}}>Buildings here: {myFac.map((f,i)=><span key={f.name}>{i>0?", ":""}<button onClick={()=>open(f.name)} style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer"}}>{f.name}</button></span>)}</div>}
      <div className="mt-3 flex items-center gap-2 text-xs flex-wrap" style={{color:"#6B5744"}}>
        <span className="font-bold" style={{color:"#5C462B"}}>Maintenance app site:</span>
        <select value={a.maint_asset_id??""} onChange={e=>saveAsset(a.name,{maint_asset_id:e.target.value===""?null:parseInt(e.target.value)})} className="text-xs rounded px-2 py-1" style={capInput}><option value="">not linked</option>{maintSites.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>
        {a.maint_asset_id&&<span>{myIssues.length} work orders in 3 years · {capMoney(repairCost)} labor and parts{cost>0&&repairCost/3/cost>0.10?<b style={{color:"#E35205"}}> · repairs above 10% of replacement value a year</b>:""}</span>}
        {maintSites.length===0&&<span style={{color:"#A09080"}}>(no sites found in the maintenance app)</span>}
      </div>
    </div>

    {a.kind==="park"&&(
      <div className="rounded p-4" style={capCard}>
        <div className="flex items-center justify-between">
          <div className="text-sm font-bold" style={{color:"#3d2b1a"}}>Framework score</div>
          {!edit?<button onClick={()=>setEdit(true)} className="text-xs font-bold px-3 py-1 rounded" style={capBtn(false)}>Edit scores</button>
               :<div className="flex gap-2"><button onClick={saveScores} className="text-xs font-bold px-3 py-1 rounded" style={capBtn(true)}>Save</button><button onClick={()=>setEdit(false)} className="text-xs font-bold px-3 py-1 rounded" style={capBtn(false)}>Cancel</button></div>}
        </div>
        <div className="text-xs mb-2" style={{color:"#8A7A6A"}}>Each category is scored 0 to 4.  Lower scores mean more need.  Categories with weight 0 are shown but not counted.  Computed categories come from the data and cannot be edited here.</div>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:"13px"}}>
          <thead><tr style={capThead}><th style={capTd()}>Category</th><th style={capTd(true)}>Weight</th><th style={capTd(true)}>Score</th><th style={capTd(true)}>Weighted</th></tr></thead>
          <tbody>{CIF_CATS.map(c=>{const w=parseFloat(weights[c.key])||0;const v=c.computed?sa[c.field]:(edit?scores[c.field]:sa[c.field]);const n=v===""||v===null||v===undefined?null:parseFloat(v);return (
            <tr key={c.key} style={{borderTop:"1px solid rgba(92,70,43,0.08)",opacity:w>0?1:0.55}}>
              <td style={capTd()}><div style={{fontWeight:600}}>{c.label}{c.key==="invest"&&sa._years_since!==null&&sa._years_since!==undefined?` (${sa._years_since} yr)`:""}{c.key==="trend"&&sa.visits_2023&&sa.visits_2024?` (${((sa.visits_2024-sa.visits_2023)/sa.visits_2023*100).toFixed(0)}%)`:""}</div><div className="text-xs" style={{color:"#A09080"}}>{c.help}</div></td>
              <td style={capTd(true)}>{Math.round(w*100)}%</td>
              <td style={capTd(true)}>{edit&&!c.computed?<input type="number" min="0" max="4" step="1" value={scores[c.field]} onChange={e=>setScores(s=>({...s,[c.field]:e.target.value}))} className="text-xs rounded px-1 py-0.5" style={{width:56,border:"1px solid rgba(92,70,43,0.3)",textAlign:"right"}}/>:(n===null?"—":n)}</td>
              <td style={capTd(true)}>{n===null||w<=0?"—":(n*w).toFixed(2)}</td>
            </tr>);})}
            <tr style={{borderTop:"2px solid rgba(92,70,43,0.2)",fontWeight:700}}><td style={capTd()}>Weighted score</td><td/><td/><td style={capTd(true)}>{(()=>{const v=capWeightedScore(previewSrc,weights);return v===null?"—":v.toFixed(2);})()}</td></tr>
          </tbody>
        </table>
        {edit&&<textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Notes on condition or scoring" className="text-xs rounded p-2 mt-2 w-full" style={{...capInput,minHeight:50}}/>}
        {!edit&&a.notes&&<div className="text-xs mt-2" style={{color:"#6B5744"}}>{a.notes}</div>}
      </div>
    )}

    <div className="rounded overflow-hidden" style={capCard}>
      <div className="px-4 py-2 text-sm font-bold flex items-center justify-between" style={{background:"#F8F6F2",color:"#3d2b1a"}}><span>Assets ({its.length})</span><span className="text-xs font-normal" style={{color:"#8A7A6A"}}>Rate condition here.  Click a name for the full editor.</span></div>
      {its.length===0?<div className="p-4 text-xs" style={{color:"#A09080"}}>No assets recorded here.  Add one on the Hot List.</div>:
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:"13px"}}>
        <thead><tr style={capThead}><th style={capTd()}>Asset</th><th style={capTd()}>Condition</th><th style={capTd()}>Crit.</th><th style={capTd(true)}>Risk</th><th style={capTd()}>Priority</th><th style={capTd(true)}>Installed</th><th style={capTd(true)}>Replace by</th><th style={capTd(true)}>Cost today</th><th style={capTd()}>Status</th></tr></thead>
        <tbody>{[...its].sort((x,y)=>capRisk(y,thisYear,rules)-capRisk(x,thisYear,rules)||(x.priority??9)-(y.priority??9)).map(it=>{const pr=capPri(it.priority);const ey=capEffYear(it,thisYear);const late=ey&&ey<=thisYear&&capOpen(it);const cls=capCritClass(it,rules);const rk=capRisk(it,thisYear,rules);return (
          <React.Fragment key={it.id}>
          <tr style={{borderTop:"1px solid rgba(92,70,43,0.08)",opacity:capOpen(it)?1:0.5}}>
            <td style={capTd(false,{fontWeight:600})}><button onClick={()=>setEditing(editing===it.id?null:it.id)} style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer",fontWeight:600,textAlign:"left"}}>{it.name}</button>{it.facility&&a.kind==="park"?<div className="text-xs font-normal" style={{color:"#A09080"}}>{it.facility}</div>:null}{it.photo_url?<a href={it.photo_url} target="_blank" rel="noreferrer" className="text-xs ml-1" style={{color:"#007A99"}}>📷</a>:null}</td>
            <td style={capTd()}><CapCondSelect it={it} save={saveItem} scale={cfg.condition_scale} thisYear={thisYear} staffName={staffName} compact/></td>
            <td style={capTd()}><span className="text-xs font-bold" style={{color:CAP_CRIT[cls].color}} title={CAP_CRIT[cls].label}>{CAP_CRIT[cls].short}</span></td>
            <td style={capTd(true,{fontWeight:700,color:capRiskColor(rk)})}>{rk}</td>
            <td style={capTd()}><span className="text-xs font-bold px-2 py-0.5 rounded" style={{background:pr.bg,color:pr.fg}}>{pr.t}</span></td>
            <td style={capTd(true)}>{it.install_year||"—"}{it.useful_life?<span className="text-xs" style={{color:"#A09080"}}> · {it.useful_life}y</span>:null}</td>
            <td style={capTd(true,{color:late?"#E35205":undefined,fontWeight:late?700:400})}>{ey||"—"}{it.condition&&it.repl_year&&ey!==it.repl_year?<span className="text-xs" style={{color:"#A09080"}}> (was {it.repl_year})</span>:null}</td>
            <td style={capTd(true)}>{capMoney(it.repl_cost)}</td>
            <td style={capTd(false,{color:"#6B5744"})}>{(CAP_STATUS.find(s=>s[0]===it.status)||["","Open"])[1]}{it.funding_fy?` · FY ${it.funding_fy}`:""}</td>
          </tr>
          {editing===it.id&&<tr><td colSpan={9} style={{padding:"4px 8px 10px"}}><CapItemEditor it={it} save={saveItem} thisYear={thisYear} rules={rules} cfg={cfg} staffName={staffName} maintSites={maintSites} onClose={()=>setEditing(null)}/></td></tr>}
          </React.Fragment>);})}</tbody>
      </table>}
    </div>

    {rooms.filter(r=>r.facility===a.name).length>0&&<div className="rounded p-4" style={capCard}>
      <div className="text-sm font-bold mb-2" style={{color:"#3d2b1a"}}>Rooms and rentable areas</div>
      <div className="flex gap-1 flex-wrap">{rooms.filter(r=>r.facility===a.name).map(r=><span key={r.id} className="text-xs px-2 py-0.5 rounded" style={{background:"#F3EFE8",color:"#5C462B"}}>{r.room}: {capNum(r.sqft)} sf</span>)}</div>
    </div>}

    <div className="rounded overflow-hidden" style={capCard}>
      <div className="px-4 py-2 text-sm font-bold" style={{background:"#F8F6F2",color:"#3d2b1a"}}>Capital history ({myHist.length}) · {capMoneyK(histTotal)}</div>
      {myHist.length===0?<div className="p-4 text-xs" style={{color:"#A09080"}}>Nothing recorded yet.  Add entries on the Capital History tab.</div>:
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:"13px"}}>
        <thead><tr style={capThead}><th style={capTd()}>FY</th><th style={capTd()}>Project</th><th style={capTd()}>Facility</th><th style={capTd(true)}>Total</th></tr></thead>
        <tbody>{[...myHist].sort((x,y)=>x.fy.localeCompare(y.fy)).map(h=>(
          <tr key={h.id} style={{borderTop:"1px solid rgba(92,70,43,0.08)"}}><td style={capTd(false,{fontWeight:600})}>{h.fy}</td><td style={capTd()}>{h.description}{h.new_construction?<span className="text-xs ml-1" style={{color:"#A09080"}}>(new construction)</span>:null}{h.notes?<div className="text-xs" style={{color:"#A09080"}}>{h.notes}</div>:null}</td><td style={capTd(false,{color:"#6B5744"})}>{h.facility||""}</td><td style={capTd(true)}>{capMoney(h.total)}</td></tr>))}</tbody>
      </table>}
    </div>

    {myAda&&<div className="rounded p-4" style={capCard}>
      <div className="text-sm font-bold mb-1" style={{color:"#3d2b1a"}}>ADA transition plan</div>
      <div className="text-xs" style={{color:"#6B5744"}}>{myAda.items_2025} barriers identified in 2025 · {myAda.completed} completed · <b>{myAda.remaining} open</b> ({myAda.p1_open} priority 1) · {capMoney(myAda.remaining_cost)} estimated to finish · {myAda.status}</div>
    </div>}

    {myAssess.length>0&&<div className="rounded overflow-hidden" style={capCard}>
      <div className="px-4 py-2 text-sm font-bold" style={{background:"#F8F6F2",color:"#3d2b1a"}}>Facility assessment ({myAssess.length} items · {capMoneyK(myAssess.reduce((s,r)=>s+(parseFloat(r.cost_2024)||0),0))} in 2024 dollars)</div>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:"12px"}}>
        <thead><tr style={capThead}><th style={capTd()}>Ref</th><th style={capTd()}>Item</th><th style={capTd()}>Recommendation</th><th style={capTd()}>Priority</th><th style={capTd(true)}>Cost 2024</th><th style={capTd()}>Scheduled</th></tr></thead>
        <tbody>{myAssess.map(r=>(
          <tr key={r.id} style={{borderTop:"1px solid rgba(92,70,43,0.08)"}}><td style={capTd(false,{fontWeight:600})}>{r.ref}</td><td style={capTd()}>{r.item}<div className="text-xs" style={{color:"#A09080"}}>{r.issue}</div></td><td style={capTd(false,{color:"#6B5744"})}>{r.recommendation}</td><td style={capTd()}>{r.priority}</td><td style={capTd(true)}>{capMoney(r.cost_2024)}</td><td style={capTd(false,{whiteSpace:"nowrap"})}>{r.schedule&&typeof r.schedule==="object"?Object.entries(r.schedule).map(([y,v])=>`${y}: ${capMoneyK(v)}`).join(", "):""}</td></tr>))}</tbody>
      </table>
    </div>}
  </div>);
}

function CapHotList(P){
  const {items,parks,facilities,byName,parkScore,thisYear,curFY,rules,cfg,esc,saveItem,addItem,staffName,maintSites}=P;
  const [mode,setMode]=useState("backlog");
  const [loc,setLoc]=useState("all");
  const [type,setType]=useState("all");
  const [status,setStatus]=useState("open");
  const [q,setQ]=useState("");
  const [editing,setEditing]=useState(null);
  const [adding,setAdding]=useState(false);
  const [draft,setDraft]=useState({item_type:"amenity",location:"",facility:"",name:"",priority:1,install_year:"",useful_life:"",repl_cost:"",condition:""});
  const locs=[...new Set(items.map(it=>it.location).filter(Boolean))].sort();
  const pScore=it=>parkScore(byName[it.location]);
  let rows=items.filter(it=>{
    if(status==="open"&&!capOpen(it))return false;
    if(status!=="open"&&status!=="all"&&it.status!==status)return false;
    if(mode==="backlog"&&!capIsBacklog(it,thisYear))return false;
    if(mode==="risk"&&capRisk(it,thisYear,rules)<8)return false;
    if(mode==="01"&&!(it.priority===0||it.priority===1))return false;
    if(mode==="5yr"){const e=capEffYear(it,thisYear);if(!(e!==null&&e<=thisYear+5))return false;}
    if(mode==="unrated"&&it.condition)return false;
    if(loc!=="all"&&it.location!==loc)return false;
    if(type!=="all"&&it.item_type!==type)return false;
    if(q&&!(`${it.name} ${it.location} ${it.facility||""}`.toLowerCase().includes(q.toLowerCase())))return false;
    return true;
  });
  rows.sort((x,y)=>{
    const rx=x.rank_override??9999, ry=y.rank_override??9999; if(rx!==ry)return rx-ry;
    const kx=capRisk(x,thisYear,rules), ky=capRisk(y,thisYear,rules); if(kx!==ky)return ky-kx;
    const px=x.priority??9, py=y.priority??9; if(px!==py)return px-py;
    const sx=pScore(x)??9, sy=pScore(y)??9; if(sx!==sy)return sx-sy;
    return (parseFloat(y.repl_cost)||0)-(parseFloat(x.repl_cost)||0);
  });
  const total=rows.reduce((s,it)=>s+(parseFloat(it.repl_cost)||0),0);
  const opTotal=rows.reduce((s,it)=>s+(parseFloat(it.op_impact)||0),0);
  const escCsv=v=>{const t=String(v??"");return /[",\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;};
  function exportCSV(){
    const lines=[["Rank","Risk","Condition","Rated on","Criticality","Priority","Asset","Location","Facility","Type","Installed","Useful life","Replace by (effective)","Years past due","Cost today","Future cost","Park score","Status","Funding FY","Operating impact","One for one","Removal reason","Finance ID","Notes"].join(",")];
    rows.forEach((it,i)=>{const e=capEffYear(it,thisYear);lines.push([it.rank_override??i+1,capRisk(it,thisYear,rules),it.condition||`~${capCondFactor(it,thisYear)}`,it.condition_date||"",CAP_CRIT[capCritClass(it,rules)].label,it.priority??"",it.name,it.location,it.facility||"",it.item_type,it.install_year||"",it.useful_life||"",e||"",e?Math.max(0,thisYear-e):"",it.repl_cost||"",Math.round(capFuture(it,thisYear,esc)),pScore(it)?.toFixed(2)||"",it.status||"open",it.funding_fy||"",it.op_impact||"",it.one_for_one||"",it.removal_reason||"",it.finance_asset_id||"",it.notes||""].map(escCsv).join(","));});
    const blob=new Blob([lines.join("\n")],{type:"text/csv"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`${DISTRICT_CONFIG.reportPrefix}-Hot-List-${curFY}.csv`;a.click();
  }
  const sel=(v,set,opts)=><select value={v} onChange={e=>set(e.target.value)} className="text-xs rounded px-2 py-1.5" style={capInput}>{opts.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>;
  const fyOpts=Array.from({length:8},(_,i)=>capYearToFY(capFYtoYear(curFY)+i));
  async function setStatus_(it,v){
    if(v==="removed"&&!it.removal_reason){const r=prompt("Removing without replacing.  Why?  (Placer count, cost per visit, duplicate amenity…)");if(!r)return;await saveItem(it.id,{status:v,removal_reason:r});return;}
    await saveItem(it.id,{status:v});
  }
  return (<div className="space-y-3">
    <div className="rounded p-3 text-xs" style={{...capCard,color:"#6B5744"}}>
      <b style={{color:"#3d2b1a"}}>The hot list is the asset inventory, ranked by risk.</b>  Risk = condition (1 to 5, rated or estimated from age) × criticality (safety and operations 3, deterioration 2, appearance 1).  Your manual rank pins anything to the top.  Ties break on priority, then the park's framework score, then cost.  Priority meanings: {Object.entries(CAP_PRIORITY_DEF).map(([k,v])=>`${k}: ${v}`).join("  ")}  Nothing new goes in without something coming out or its own plan to pay for upkeep; the one for one and operating impact fields are where that is recorded.
    </div>
    <div className="flex items-center gap-2 flex-wrap">
      {sel(mode,setMode,[["backlog","Backlog: past due or poor"],["risk","High risk (8+)"],["01","Priority 0 and 1"],["5yr","Due within 5 years"],["unrated","Condition not rated"],["all","Everything"]])}
      {sel(type,setType,[["all","All types"],["amenity","Park amenities"],["facility","Facility assets"],["vehicle","Vehicles"]])}
      {sel(loc,setLoc,[["all","All locations"],...locs.map(l=>[l,l])])}
      {sel(status,setStatus,[["open","Not done"],["all","All statuses"],...CAP_STATUS])}
      <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search" className="text-xs rounded px-2 py-1.5" style={{...capInput,width:130}}/>
      <div className="flex-1"/>
      <button onClick={()=>setAdding(v=>!v)} className="text-xs font-bold px-3 py-1.5 rounded" style={capBtn(false)}>{adding?"Cancel":"+ Add asset"}</button>
      <button onClick={exportCSV} className="text-xs font-bold px-3 py-1.5 rounded text-white" style={{background:"#5C462B"}}>⬇ CSV</button>
    </div>
    {adding&&<div className="rounded p-3 grid gap-2 sm:grid-cols-4" style={capCard}>
      <select value={draft.item_type} onChange={e=>setDraft(d=>({...d,item_type:e.target.value}))} className="text-xs rounded px-2 py-1.5" style={capInput}><option value="amenity">Park amenity</option><option value="facility">Facility asset</option><option value="vehicle">Vehicle</option></select>
      <select value={draft.location} onChange={e=>setDraft(d=>({...d,location:e.target.value}))} className="text-xs rounded px-2 py-1.5" style={capInput}><option value="">Location…</option>{parks.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}<option value="Fleet">Fleet</option></select>
      <select value={draft.facility} onChange={e=>setDraft(d=>({...d,facility:e.target.value}))} className="text-xs rounded px-2 py-1.5" style={capInput}><option value="">Facility (if any)…</option>{facilities.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}</select>
      <input value={draft.name} onChange={e=>setDraft(d=>({...d,name:e.target.value}))} placeholder="Asset name" className="text-xs rounded px-2 py-1.5" style={capInput}/>
      <select value={draft.priority} onChange={e=>setDraft(d=>({...d,priority:parseInt(e.target.value)}))} className="text-xs rounded px-2 py-1.5" style={capInput}>{[0,1,2,3].map(p=><option key={p} value={p}>Priority {p}</option>)}</select>
      <select value={draft.condition} onChange={e=>setDraft(d=>({...d,condition:e.target.value}))} className="text-xs rounded px-2 py-1.5" style={capInput}><option value="">Condition not rated</option>{cfg.condition_scale.map(s=><option key={s.v} value={s.v}>{s.v} · {s.label}</option>)}</select>
      <input type="number" value={draft.install_year} onChange={e=>setDraft(d=>({...d,install_year:e.target.value}))} placeholder="Installed (year)" className="text-xs rounded px-2 py-1.5" style={capInput}/>
      <input type="number" value={draft.useful_life} onChange={e=>setDraft(d=>({...d,useful_life:e.target.value}))} placeholder="Useful life (years)" className="text-xs rounded px-2 py-1.5" style={capInput}/>
      <input type="number" value={draft.repl_cost} onChange={e=>setDraft(d=>({...d,repl_cost:e.target.value}))} placeholder="Replacement cost today" className="text-xs rounded px-2 py-1.5" style={capInput}/>
      <button disabled={!draft.name||!draft.location} onClick={async()=>{const iy=parseInt(draft.install_year)||null,ul=parseInt(draft.useful_life)||null;const c=draft.condition?parseInt(draft.condition):null;await addItem({item_type:draft.item_type,location:draft.location,facility:draft.facility||null,name:draft.name,priority:draft.priority,install_year:iy,useful_life:ul,repl_cost:parseFloat(draft.repl_cost)||null,repl_year:iy&&ul?iy+ul:null,condition:c,condition_date:c?new Date().toISOString().slice(0,10):null,condition_by:c?staffName:null});setAdding(false);setDraft(d=>({...d,name:"",repl_cost:"",condition:""}));}} className="text-xs font-bold px-3 py-1.5 rounded" style={{...capBtn(true),opacity:!draft.name||!draft.location?0.5:1}}>Add to inventory</button>
    </div>}
    <div className="text-xs" style={{color:"#8A7A6A"}}>{rows.length} assets · {capMoneyK(total)} to replace at today's cost{opTotal?` · operating impact ${opTotal>0?"+":""}${capMoneyK(opTotal)}/yr`:""}</div>
    <div className="rounded overflow-hidden" style={capCard}>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:"12px"}}>
        <thead><tr style={capThead}><th style={capTd(true)}>#</th><th style={capTd(true)}>Risk</th><th style={capTd()}>Cond.</th><th style={capTd()}>Pri</th><th style={capTd()}>Asset</th><th style={capTd()}>Location</th><th style={capTd(true)}>By</th><th style={capTd(true)}>Late</th><th style={capTd(true)}>Cost today</th><th style={capTd()}>Status</th><th style={capTd()}>Fund FY</th></tr></thead>
        <tbody>{rows.map((it,i)=>{const pr=capPri(it.priority);const ey=capEffYear(it,thisYear);const late=ey?thisYear-ey:null;const rk=capRisk(it,thisYear,rules);const cls=capCritClass(it,rules);return (
          <React.Fragment key={it.id}>
          <tr style={{borderTop:"1px solid rgba(92,70,43,0.08)",background:editing===it.id?"#FBFAF7":undefined}}>
            <td style={capTd(true)}><input type="number" value={it.rank_override??""} placeholder={String(i+1)} onChange={e=>saveItem(it.id,{rank_override:e.target.value===""?null:parseInt(e.target.value)})} className="text-xs rounded px-1" style={{width:42,border:"1px solid rgba(92,70,43,0.2)",textAlign:"right",fontWeight:it.rank_override!=null?700:400}}/></td>
            <td style={capTd(true,{fontWeight:700,color:capRiskColor(rk)})} title={`${CAP_CRIT[cls].label} × condition ${capCondFactor(it,thisYear)}`}>{rk}<div className="text-xs font-normal" style={{color:CAP_CRIT[cls].color}}>{CAP_CRIT[cls].short}</div></td>
            <td style={capTd()}><CapCondSelect it={it} save={saveItem} scale={cfg.condition_scale} thisYear={thisYear} staffName={staffName} compact/></td>
            <td style={capTd()}><select value={it.priority??""} onChange={e=>saveItem(it.id,{priority:e.target.value===""?null:parseInt(e.target.value)})} className="text-xs rounded px-1 py-0.5 font-bold" style={{background:pr.bg,color:pr.fg,border:"none"}}><option value="">—</option>{[0,1,2,3].map(p=><option key={p} value={p}>{p}</option>)}</select></td>
            <td style={capTd(false,{fontWeight:600,color:"#3d2b1a"})}><button onClick={()=>setEditing(editing===it.id?null:it.id)} style={{color:"#007A99",background:"none",border:"none",padding:0,cursor:"pointer",fontWeight:600,textAlign:"left"}}>{it.name}</button>{it.facility?<div className="text-xs font-normal" style={{color:"#A09080"}}>{it.facility}</div>:null}{it.one_for_one?<div className="text-xs font-normal" style={{color:"#6B5744"}}>↔ {it.one_for_one}</div>:null}</td>
            <td style={capTd(false,{color:"#6B5744"})}>{it.location}</td>
            <td style={capTd(true)}>{ey||"—"}</td>
            <td style={capTd(true,{color:late>0?"#E35205":undefined,fontWeight:late>0?700:400})}>{late===null?"—":late>0?`${late} yr`:"—"}</td>
            <td style={capTd(true)}>{capMoney(it.repl_cost)}</td>
            <td style={capTd()}><select value={it.status||"open"} onChange={e=>setStatus_(it,e.target.value)} className="text-xs rounded px-1 py-0.5" style={capInput}>{CAP_STATUS.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></td>
            <td style={capTd()}><select value={it.funding_fy||""} onChange={e=>saveItem(it.id,{funding_fy:e.target.value||null})} className="text-xs rounded px-1 py-0.5" style={capInput}><option value="">—</option>{fyOpts.map(f=><option key={f} value={f}>{f}</option>)}</select></td>
          </tr>
          {editing===it.id&&<tr><td colSpan={11} style={{padding:"4px 8px 10px"}}><CapItemEditor it={it} save={saveItem} thisYear={thisYear} rules={rules} cfg={cfg} staffName={staffName} maintSites={maintSites} onClose={()=>setEditing(null)}/></td></tr>}
          </React.Fragment>);})}</tbody>
      </table>
    </div>
  </div>);
}

function CapFleet(P){
  const {items,thisYear,saveItem,cfg,staffName,rules}=P;
  const vehicles=items.filter(it=>it.item_type==="vehicle"&&capOpen(it)).map(it=>({it,score:capVehicleScore(it,thisYear)})).sort((a,b)=>b.score-a.score);
  const band=(s,it)=>(it.mileage==null&&it.annual_repair_cost==null)?{t:"Needs data",c:"#A09080"}:s>=65?{t:"Replace",c:"#E35205"}:s>=50?{t:"Prepare",c:"#8A5E00"}:{t:"Retain",c:"#4A6B00"};
  const Cell=({it,k,w=90,step="1"})=><input type="number" step={step} defaultValue={it[k]??""} onBlur={e=>{const v=e.target.value===""?null:parseFloat(e.target.value);if(v!==(it[k]??null))saveItem(it.id,{[k]:v});}} className="text-xs rounded px-1 py-0.5" style={{...capInput,width:w,textAlign:"right"}}/>;
  return (<div className="space-y-3">
    <div className="rounded p-3 text-xs" style={{...capCard,color:"#6B5744"}}><b style={{color:"#3d2b1a"}}>Fleet replacement score, 0 to 100.</b>  Age against useful life (35 points), mileage against 15,000 miles a year of life (25), last twelve months of repairs against 15% of replacement cost (30), and downtime (10).  Under 50 retain, 50 to 65 prepare to replace, 65 and up replace.  Fill in mileage, repairs and downtime once a year; the score updates as you type.  This is the method small municipal fleets use; it keeps a cheap car and a bucket truck from being judged by the same rule.</div>
    <div className="rounded overflow-hidden" style={capCard}>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:"12px"}}>
        <thead><tr style={capThead}><th style={capTd()}>Vehicle</th><th style={capTd(true)}>Year</th><th style={capTd(true)}>Age / life</th><th style={capTd(true)}>Mileage</th><th style={capTd(true)}>Repairs 12 mo</th><th style={capTd(true)}>Downtime days</th><th style={capTd()}>Condition</th><th style={capTd(true)}>Score</th><th style={capTd()}>Call</th><th style={capTd(true)}>Replace cost</th><th style={capTd()}>Status</th></tr></thead>
        <tbody>{vehicles.map(({it,score})=>{const b=band(score,it);return (
          <tr key={it.id} style={{borderTop:"1px solid rgba(92,70,43,0.08)"}}>
            <td style={capTd(false,{fontWeight:600,color:"#3d2b1a"})}>{it.name}</td>
            <td style={capTd(true)}>{it.install_year||"—"}</td>
            <td style={capTd(true)}>{it.install_year?`${thisYear-it.install_year} / ${it.useful_life||"—"}`:"—"}</td>
            <td style={capTd(true)}><Cell it={it} k="mileage" w={90} step="1000"/></td>
            <td style={capTd(true)}><Cell it={it} k="annual_repair_cost" w={90} step="100"/></td>
            <td style={capTd(true)}><Cell it={it} k="downtime_days" w={60}/></td>
            <td style={capTd()}><CapCondSelect it={it} save={saveItem} scale={cfg.condition_scale} thisYear={thisYear} staffName={staffName} compact/></td>
            <td style={capTd(true,{fontWeight:700,color:b.c})}>{score}</td>
            <td style={capTd()}><span className="text-xs font-bold px-2 py-0.5 rounded" style={{background:"#F3EFE8",color:b.c}}>{b.t}</span></td>
            <td style={capTd(true)}>{capMoney(it.repl_cost)}</td>
            <td style={capTd()}><select value={it.status||"open"} onChange={e=>saveItem(it.id,{status:e.target.value})} className="text-xs rounded px-1 py-0.5" style={capInput}>{CAP_STATUS.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></td>
          </tr>);})}</tbody>
      </table>
    </div>
  </div>);
}

function CapHistory(P){
  const {history,parks,facilities,addHistory,updateHistory,deleteHistory,curFY}=P;
  const assets=[...facilities,...parks];
  const fys=[...new Set(history.map(h=>h.fy))].sort();
  const facs=[...new Set(history.map(h=>h.facility||h.location))].sort();
  const [openFac,setOpenFac]=useState(null);
  const [adding,setAdding]=useState(false);
  const [draft,setDraft]=useState({fy:curFY,facility:"",location:"",description:"",total:"",notes:"",new_construction:false});
  const cell=(f,fy)=>history.filter(h=>(h.facility||h.location)===f&&h.fy===fy).reduce((s,h)=>s+(parseFloat(h.total)||0),0);
  const rowTot=f=>history.filter(h=>(h.facility||h.location)===f).reduce((s,h)=>s+(parseFloat(h.total)||0),0);
  const colTot=fy=>history.filter(h=>h.fy===fy).reduce((s,h)=>s+(parseFloat(h.total)||0),0);
  const grand=history.reduce((s,h)=>s+(parseFloat(h.total)||0),0);
  return (<div className="space-y-3">
    <div className="rounded p-3 text-xs flex items-start justify-between gap-3 flex-wrap" style={{...capCard,color:"#6B5744"}}>
      <div><b style={{color:"#3d2b1a"}}>Capital spending by facility and fiscal year.</b>  Loaded from the planner's 2016 to 2025 table and the Fitness Center ledger.  Add entries as projects close so every building has its history in one place.  Mark new construction so it stays out of the renewal rate.</div>
      <button onClick={()=>setAdding(v=>!v)} className="text-xs font-bold px-3 py-1.5 rounded shrink-0" style={capBtn(false)}>{adding?"Cancel":"+ Add entry"}</button>
    </div>
    {adding&&<div className="rounded p-3 grid gap-2 sm:grid-cols-3" style={capCard}>
      <select value={draft.fy} onChange={e=>setDraft(d=>({...d,fy:e.target.value}))} className="text-xs rounded px-2 py-1.5" style={capInput}>{Array.from({length:14},(_,i)=>capYearToFY(2016+i)).map(f=><option key={f} value={f}>FY {f}</option>)}</select>
      <select value={draft.facility||draft.location} onChange={e=>{const f=assets.find(a=>a.name===e.target.value);setDraft(d=>({...d,facility:f&&f.kind==="facility"?f.name:"",location:f?(f.kind==="park"?f.name:(f.park||"")):""}));}} className="text-xs rounded px-2 py-1.5" style={capInput}><option value="">Facility or park…</option>{facilities.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}<option disabled>── parks ──</option>{parks.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}</select>
      <input value={draft.description} onChange={e=>setDraft(d=>({...d,description:e.target.value}))} placeholder="Project" className="text-xs rounded px-2 py-1.5" style={capInput}/>
      <input type="number" value={draft.total} onChange={e=>setDraft(d=>({...d,total:e.target.value}))} placeholder="Total $" className="text-xs rounded px-2 py-1.5" style={capInput}/>
      <input value={draft.notes} onChange={e=>setDraft(d=>({...d,notes:e.target.value}))} placeholder="Notes" className="text-xs rounded px-2 py-1.5" style={capInput}/>
      <label className="text-xs flex items-center gap-2" style={{color:"#5C462B"}}><input type="checkbox" checked={draft.new_construction} onChange={e=>setDraft(d=>({...d,new_construction:e.target.checked}))}/>New construction (not renewal)</label>
      <button disabled={!draft.description||!draft.total||(!draft.facility&&!draft.location)} onClick={async()=>{await addHistory({fy:draft.fy,facility:draft.facility||null,location:draft.location||null,description:draft.description,total:parseFloat(draft.total),purchased:parseFloat(draft.total),notes:draft.notes||null,new_construction:draft.new_construction});setAdding(false);setDraft(d=>({...d,description:"",total:"",notes:"",new_construction:false}));}} className="text-xs font-bold px-3 py-1.5 rounded" style={capBtn(true)}>Add</button>
    </div>}
    <div className="rounded overflow-x-auto" style={capCard}>
      <table style={{borderCollapse:"collapse",fontSize:"12px",minWidth:"100%"}}>
        <thead><tr style={capThead}><th style={capTd()}>Facility</th>{fys.map(fy=><th key={fy} style={capTd(true)}>{fy}</th>)}<th style={capTd(true)}>Total</th></tr></thead>
        <tbody>
          {facs.map(f=>(<React.Fragment key={f}>
            <tr style={{borderTop:"1px solid rgba(92,70,43,0.08)",cursor:"pointer"}} onClick={()=>setOpenFac(openFac===f?null:f)}>
              <td style={capTd(false,{fontWeight:600,color:"#007A99",whiteSpace:"nowrap"})}>{openFac===f?"▾ ":"▸ "}{f}</td>
              {fys.map(fy=>{const v=cell(f,fy);return <td key={fy} style={capTd(true,{color:v?undefined:"#D8D0C4"})}>{v?capMoneyK(v):"·"}</td>;})}
              <td style={capTd(true,{fontWeight:700})}>{capMoneyK(rowTot(f))}</td>
            </tr>
            {openFac===f&&history.filter(h=>(h.facility||h.location)===f).sort((x,y)=>x.fy.localeCompare(y.fy)).map(h=>(
              <tr key={h.id} style={{background:"#FBFAF7"}}>
                <td colSpan={fys.length+2} style={{padding:"4px 8px 4px 28px",fontSize:"12px",color:"#6B5744"}}>
                  <span style={{fontWeight:700,color:"#3d2b1a"}}>{h.fy}</span> · {h.description} · <span style={{fontFamily:"monospace"}}>{capMoney(h.total)}</span>{h.source==="ledger"?" · ledger":h.source==="manual"?" · added":""}{h.notes?` · ${h.notes}`:""}
                  <label className="text-xs ml-3"><input type="checkbox" checked={!!h.new_construction} onChange={e=>updateHistory(h.id,{new_construction:e.target.checked})}/> new construction</label>
                  {h.source==="manual"&&<button onClick={()=>{if(confirm("Delete this entry?"))deleteHistory(h.id);}} className="text-xs ml-2" style={{color:"#E35205",background:"none",border:"none",cursor:"pointer"}}>delete</button>}
                </td>
              </tr>))}
          </React.Fragment>))}
          <tr style={{borderTop:"2px solid rgba(92,70,43,0.2)",fontWeight:700}}><td style={capTd()}>Total</td>{fys.map(fy=><td key={fy} style={capTd(true)}>{capMoneyK(colTot(fy))}</td>)}<td style={capTd(true)}>{capMoneyK(grand)}</td></tr>
        </tbody>
      </table>
    </div>
  </div>);
}

function CapFramework(P){
  const {parks,scored,weights,cfg,saveConfig,parkScore}=P;
  const [w,setW]=useState(()=>({...weights}));
  const [rulesDraft,setRulesDraft]=useState(()=>cfg.criticality_rules.map(r=>({...r})));
  const [pciT,setPciT]=useState(cfg.pci_target);
  const [escD,setEscD]=useState(cfg.escalation);
  const [softD,setSoftD]=useState(cfg.soft_cost_pct);
  const [scale,setScale]=useState(()=>cfg.condition_scale.map(s=>({...s})));
  useEffect(()=>{setW({...weights});},[weights]);
  const sum=CIF_CATS.reduce((s,c)=>s+(parseFloat(w[c.key])||0),0);
  const sp=scored.filter(p=>p.kind==="park");
  const scoredRows=sp.filter(p=>CIF_CATS.some(c=>(parseFloat(w[c.key])||0)>0&&p[c.field]!==null&&p[c.field]!==undefined)).map(p=>({p,score:capWeightedScore(p,w),stored:p.score_weighted})).sort((a,b)=>(a.score??9)-(b.score??9));
  const unscored=sp.filter(p=>!CIF_CATS.filter(c=>!c.computed).some(c=>p[c.field]!==null&&p[c.field]!==undefined));
  const short={visits:"Visits",amenities:"Amenities",population:"Population",school:"School",condition:"Condition",ada:"ADA",invest:"Invest",trend:"Trend",equity:"Equity"};
  return (<div className="space-y-3">
    <div className="rounded p-4" style={capCard}>
      <div className="text-sm font-bold" style={{color:"#3d2b1a"}}>Capital investment framework</div>
      <div className="text-xs mt-1 mb-3" style={{color:"#6B5744"}}>Every park is scored 0 to 4 on each category.  The weights turn those into one number.  <b>Lower weighted score means more need.</b>  Six categories are the planner's; three more are optional (years since last investment and visit trend are computed from the data here, equity is entered by hand from census figures) and count only when given a weight.  Weights are a district decision; change them and every park re-scores.  Condition is the one category a person has to judge.</div>
      <div className="grid gap-2 sm:grid-cols-3">
        {CIF_CATS.map(c=>(
          <label key={c.key} className="text-xs flex items-center justify-between gap-2 rounded px-3 py-2" style={{background:(parseFloat(w[c.key])||0)>0?"#F8F6F2":"#FBFAF7",opacity:(parseFloat(w[c.key])||0)>0?1:0.7}}>
            <span><b style={{color:"#3d2b1a"}}>{c.label}</b><div style={{color:"#A09080"}}>{c.help}</div></span>
            <input type="number" step="0.05" min="0" max="1" value={w[c.key]??""} onChange={e=>setW(x=>({...x,[c.key]:e.target.value}))} className="text-xs rounded px-1 py-0.5 shrink-0" style={{width:60,border:"1px solid rgba(92,70,43,0.3)",textAlign:"right"}}/>
          </label>))}
      </div>
      <div className="flex items-center gap-3 mt-3 text-xs flex-wrap">
        <span style={{color:Math.abs(sum-1)<0.001?"#4A6B00":"#E35205",fontWeight:700}}>Weights total {(sum*100).toFixed(0)}%{Math.abs(sum-1)<0.001?"":" (should be 100%)"}</span>
        <button onClick={()=>saveConfig("cif_weights",Object.fromEntries(CIF_CATS.map(c=>[c.key,parseFloat(w[c.key])||0])))} className="text-xs font-bold px-3 py-1.5 rounded" style={capBtn(true)}>Save weights</button>
        <button onClick={()=>setW({...CAP_DEFAULT_WEIGHTS})} className="text-xs font-bold px-3 py-1.5 rounded" style={capBtn(false)}>Planner's weights</button>
      </div>
    </div>

    <div className="rounded p-4" style={capCard}>
      <div className="text-sm font-bold" style={{color:"#3d2b1a"}}>Condition scale</div>
      <div className="text-xs mt-1 mb-2" style={{color:"#6B5744"}}>Five points, written so two people rating the same playground land on the same number.  Edit the words to match how your crews talk; the numbers stay 1 to 5.  Unrated assets use an estimate from age (under 40% of life used = 1, 40 to 80% = 2, 80 to 100% = 3, 100 to 125% = 4, beyond = 5) until someone rates them.</div>
      {scale.map((s,i)=>(<div key={s.v} className="flex items-center gap-2 mb-1 text-xs"><span className="font-black" style={{width:18,color:capCondColor(s.v)}}>{s.v}</span><input value={s.label} onChange={e=>setScale(x=>x.map((y,j)=>j===i?{...y,label:e.target.value}:y))} className="text-xs rounded px-2 py-1 font-bold" style={{...capInput,width:110}}/><input value={s.desc} onChange={e=>setScale(x=>x.map((y,j)=>j===i?{...y,desc:e.target.value}:y))} className="text-xs rounded px-2 py-1 flex-1" style={capInput}/></div>))}
      <button onClick={()=>saveConfig("condition_scale",scale)} className="text-xs font-bold px-3 py-1.5 rounded mt-1" style={capBtn(true)}>Save scale</button>
    </div>

    <div className="rounded p-4" style={capCard}>
      <div className="text-sm font-bold" style={{color:"#3d2b1a"}}>Criticality rules</div>
      <div className="text-xs mt-1 mb-2" style={{color:"#6B5744"}}>Each asset gets a class from the first rule whose words match its name, so specific words (fencing, signs) sit above broad ones (field, court): <b style={{color:CAP_CRIT[1].color}}>1 safety and operations</b> (playgrounds, surfacing, paths, courts, fields, lighting, roofs, pools), <b style={{color:CAP_CRIT[2].color}}>2 deterioration</b> (parking, roads, fencing, shelters, vehicles), <b style={{color:CAP_CRIT[3].color}}>3 appearance</b> (signs, benches, shade, sealers, tuckpointing).  Risk = condition × (4 − class).  Words are separated by |.</div>
      {rulesDraft.map((r,i)=>(<div key={i} className="flex items-center gap-2 mb-1 text-xs"><input value={r.match} onChange={e=>setRulesDraft(x=>x.map((y,j)=>j===i?{...y,match:e.target.value}:y))} className="text-xs rounded px-2 py-1 flex-1" style={capInput}/><select value={r.cls} onChange={e=>setRulesDraft(x=>x.map((y,j)=>j===i?{...y,cls:parseInt(e.target.value)}:y))} className="text-xs rounded px-2 py-1" style={capInput}>{[1,2,3].map(c=><option key={c} value={c}>{c} · {CAP_CRIT[c].label}</option>)}</select><button onClick={()=>setRulesDraft(x=>x.filter((_,j)=>j!==i))} className="text-xs" style={{color:"#E35205",background:"none",border:"none",cursor:"pointer"}}>remove</button></div>))}
      <div className="flex gap-2 mt-1"><button onClick={()=>setRulesDraft(x=>[...x,{match:"",cls:2}])} className="text-xs font-bold px-3 py-1.5 rounded" style={capBtn(false)}>+ Rule</button><button onClick={()=>saveConfig("criticality_rules",rulesDraft.filter(r=>r.match.trim()))} className="text-xs font-bold px-3 py-1.5 rounded" style={capBtn(true)}>Save rules</button><button onClick={()=>setRulesDraft(CAP_DEFAULT_RULES.map(r=>({...r})))} className="text-xs font-bold px-3 py-1.5 rounded" style={capBtn(false)}>Defaults</button></div>
    </div>

    <div className="rounded p-4" style={capCard}>
      <div className="text-sm font-bold" style={{color:"#3d2b1a"}}>Targets and assumptions</div>
      <div className="grid gap-3 sm:grid-cols-3 mt-2">
        <label className="text-xs" style={{color:"#5C462B"}}><div className="font-bold">Condition index target (%)</div><div style={{color:"#A09080"}}>Backlog ÷ replacement value.  San Diego uses 15; under 20 is good, 30 and up is poor.</div><input type="number" step="1" value={pciT} onChange={e=>setPciT(e.target.value)} className="text-xs rounded px-2 py-1 mt-1" style={{...capInput,width:90}}/></label>
        <label className="text-xs" style={{color:"#5C462B"}}><div className="font-bold">Cost escalation per year</div><div style={{color:"#A09080"}}>Used for future costs and the funding model.  Peer plans use 3 to 4%.  Enter 0.03 for 3%.</div><input type="number" step="0.005" value={escD} onChange={e=>setEscD(e.target.value)} className="text-xs rounded px-2 py-1 mt-1" style={{...capInput,width:90}}/></label>
        <label className="text-xs" style={{color:"#5C462B"}}><div className="font-bold">Soft cost factor</div><div style={{color:"#A09080"}}>Design, permits, contingency on top of hard cost.  Peer plans use 0.35.  Applied to replacement value, backlog and the requirement; 0 shows hard costs only.</div><input type="number" step="0.05" value={softD} onChange={e=>setSoftD(e.target.value)} className="text-xs rounded px-2 py-1 mt-1" style={{...capInput,width:90}}/></label>
      </div>
      <button onClick={async()=>{await saveConfig("pci_target",parseFloat(pciT)||15);await saveConfig("escalation",parseFloat(escD)||0);await saveConfig("soft_cost_pct",parseFloat(softD)||0);}} className="text-xs font-bold px-3 py-1.5 rounded mt-3" style={capBtn(true)}>Save targets</button>
    </div>

    <div className="rounded overflow-hidden" style={capCard}>
      <div className="px-4 py-2 text-sm font-bold" style={{background:"#F8F6F2",color:"#3d2b1a"}}>Parks ranked by need ({scoredRows.length} scored) with the weights above</div>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:"12px"}}>
        <thead><tr style={capThead}><th style={capTd(true)}>#</th><th style={capTd()}>Park</th><th style={capTd()}>Class</th>{CIF_CATS.filter(c=>(parseFloat(w[c.key])||0)>0).map(c=><th key={c.key} style={capTd(true)} title={c.label}>{short[c.key]}</th>)}<th style={capTd(true)}>Weighted</th><th style={capTd(true)}>Planner</th></tr></thead>
        <tbody>{scoredRows.map((r,i)=>(
          <tr key={r.p.name} style={{borderTop:"1px solid rgba(92,70,43,0.08)"}}>
            <td style={capTd(true,{color:"#A09080"})}>{i+1}</td>
            <td style={capTd(false,{fontWeight:600,color:"#3d2b1a"})}>{r.p.name}</td>
            <td style={capTd(false,{color:"#6B5744"})}>{(r.p.classification||"").replace(/ Parks?$/,"")}</td>
            {CIF_CATS.filter(c=>(parseFloat(w[c.key])||0)>0).map(c=><td key={c.key} style={capTd(true)}>{r.p[c.field]??"—"}</td>)}
            <td style={capTd(true,{fontWeight:700,color:r.score<1.8?"#E35205":r.score<2.3?"#8A5E00":"#4A6B00"})}>{r.score?.toFixed(2)}</td>
            <td style={capTd(true,{color:"#A09080"})}>{r.stored!=null?Number(r.stored).toFixed(2):"—"}</td>
          </tr>))}</tbody>
      </table>
    </div>
    {unscored.length>0&&<div className="text-xs rounded p-3" style={{...capCard,color:"#6B5744"}}><b>Not scored yet:</b> {unscored.map(p=>p.name).join(", ")}.  Open a park under Parks & Facilities to score it.</div>}
  </div>);
}

function CapPerAcre(P){
  const {db,parks,totalAcres,curFY,flash}=P;
  const fyList=Array.from({length:6},(_,i)=>capYearToFY(capFYtoYear(curFY)-2+i));
  const [fy,setFy]=useState(curFY);
  const c0=_fyConfig[fy]||{};
  const [cost,setCost]=useState(c0.land_maint_cost??"");
  const [acres,setAcres]=useState(c0.maintained_acres??"");
  const [fte,setFte]=useState(c0.parks_fte??"");
  const [notes,setNotes]=useState(c0.land_maint_notes||"");
  useEffect(()=>{const c=_fyConfig[fy]||{};setCost(c.land_maint_cost??"");setAcres(c.maintained_acres??"");setFte(c.parks_fte??"");setNotes(c.land_maint_notes||"");},[fy]);
  const effAcres=parseFloat(acres)||totalAcres;
  const rate=parseFloat(cost)>0&&effAcres>0?parseFloat(cost)/effAcres:null;
  const [sort,setSort]=useState({key:"cost",dir:-1});
  async function save(){
    const patch={fiscal_year:fy,land_maint_cost:parseFloat(cost)||null,maintained_acres:parseFloat(acres)||null,parks_fte:parseFloat(fte)||null,land_maint_notes:notes||null};
    const {error}=await db.from("fy_config").upsert(patch,{onConflict:"fiscal_year"});
    if(error){flash("Could not save: "+error.message);return;}
    _fyConfig[fy]={...(_fyConfig[fy]||{fiscal_year:fy}),...patch}; flash("Saved");
  }
  const rows=parks.filter(p=>parseFloat(p.acres)>0).map(p=>{const ac=parseFloat(p.acres);const c=rate?ac*rate:null;const v=p.visits_2024||null;return {p,ac,c,v,pv:c&&v?c/v:null};});
  rows.sort((a,b)=>{const g=r=>sort.key==="name"?r.p.name:sort.key==="acres"?r.ac:sort.key==="cost"?(r.c||0):sort.key==="visits"?(r.v||0):sort.key==="pv"?(r.pv??-1):(r.p.classification||"");const A=g(a),B=g(b);return (A<B?-1:A>B?1:0)*sort.dir;});
  const th=(key,label,right)=><CapTh right={right} onClick={()=>setSort(s=>({key,dir:s.key===key?-s.dir:(key==="name"||key==="class"?1:-1)}))} active={sort.key===key} dir={sort.dir}>{label}</CapTh>;
  const byClass={};rows.forEach(r=>{const k=(r.p.classification||"Other").replace(/ Parks?$/,"").replace(" / Detention / Retention Areas","");byClass[k]=byClass[k]||{ac:0,c:0,n:0};byClass[k].ac+=r.ac;byClass[k].c+=r.c||0;byClass[k].n++;});
  return (<div className="space-y-3">
    <div className="rounded p-4" style={capCard}>
      <div className="text-sm font-bold" style={{color:"#3d2b1a"}}>What does an acre cost us?</div>
      <div className="text-xs mt-1 mb-3" style={{color:"#6B5744"}}>Land only, no buildings.  Enter the year's cost of keeping parkland open: parks staff time, mowing and turf, trees, trails and paths, irrigation, litter and snow on paths, and the equipment and fuel that do it.  Leave out anything tied to a building, pool or parking lot; buildings already pay through the facility charge.  Divide by the acres actually maintained (default: every park's acreage, {capNum(totalAcres)} acres) and you have the cost of one acre for one year.</div>
      <div className="grid gap-2 sm:grid-cols-5 items-end">
        <label className="text-xs font-bold" style={{color:"#5C462B"}}>Fiscal year<select value={fy} onChange={e=>setFy(e.target.value)} className="text-xs rounded px-2 py-1.5 w-full font-normal" style={capInput}>{fyList.map(f=><option key={f} value={f}>FY {f}</option>)}</select></label>
        <label className="text-xs font-bold" style={{color:"#5C462B"}}>Land maintenance cost ($/yr)<input type="number" value={cost} onChange={e=>setCost(e.target.value)} placeholder="from Parks" className="text-xs rounded px-2 py-1.5 w-full font-normal" style={capInput}/></label>
        <label className="text-xs font-bold" style={{color:"#5C462B"}}>Acres maintained<input type="number" value={acres} onChange={e=>setAcres(e.target.value)} placeholder={capNum(totalAcres)} className="text-xs rounded px-2 py-1.5 w-full font-normal" style={capInput}/></label>
        <label className="text-xs font-bold" style={{color:"#5C462B"}}>Parks maintenance FTEs<input type="number" step="0.5" value={fte} onChange={e=>setFte(e.target.value)} placeholder="e.g. 12" className="text-xs rounded px-2 py-1.5 w-full font-normal" style={capInput}/></label>
        <button onClick={save} className="text-xs font-bold px-3 py-2 rounded" style={capBtn(true)}>Save for FY {fy}</button>
      </div>
      <input value={notes} onChange={e=>setNotes(e.target.value)} placeholder="What the cost includes (so next year's number is built the same way)" className="text-xs rounded px-2 py-1.5 w-full mt-2" style={capInput}/>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <CapTile label="Cost per acre" value={rate?capMoney(rate):"—"} sub={rate?"per year":"enter the land cost above"} color="#00A9CE"/>
      <CapTile label="Acres maintained" value={capNum(effAcres)} sub={`${parks.length} parks`}/>
      <CapTile label="Acres per FTE" value={parseFloat(fte)>0?capNum(effAcres/parseFloat(fte)):"—"} sub="Missoula tracked 1 FTE per 175 acres"/>
      <CapTile label="NRPA median" value="$9,470" sub="operating $ per acre, all agencies; $11,004 for 20k to 50k residents.  Includes buildings, so your land only number should be lower." color="#5C462B"/>
    </div>
    {rate&&<div className="rounded p-3 flex gap-4 flex-wrap text-xs" style={capCard}>{Object.entries(byClass).sort((a,b)=>b[1].c-a[1].c).map(([k,v])=><div key={k}><b style={{color:"#3d2b1a"}}>{k}</b>: {v.n} parks · {capNum(v.ac)} ac · {capMoneyK(v.c)}/yr</div>)}</div>}
    <div className="rounded overflow-hidden" style={capCard}>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:"13px"}}>
        <thead><tr style={capThead}>{th("name","Park")}{th("class","Class")}{th("acres","Acres",true)}{th("cost","Cost per year",true)}{th("visits","Visits 2024",true)}{th("pv","Cost per visit",true)}</tr></thead>
        <tbody>{rows.map(r=>(
          <tr key={r.p.name} style={{borderTop:"1px solid rgba(92,70,43,0.08)"}}>
            <td style={capTd(false,{fontWeight:600,color:"#3d2b1a"})}>{r.p.name}</td>
            <td style={capTd(false,{color:"#6B5744"})}>{(r.p.classification||"—").replace(/ Parks?$/,"").replace(" / Detention / Retention Areas","")}</td>
            <td style={capTd(true)}>{capNum(r.ac)}</td>
            <td style={capTd(true)}>{r.c?capMoney(r.c):"—"}</td>
            <td style={capTd(true)}>{r.v?r.v.toLocaleString():"—"}</td>
            <td style={capTd(true,{color:r.pv!=null&&r.pv>5?"#E35205":undefined,fontWeight:r.pv!=null&&r.pv>5?700:400})}>{r.pv!=null?capMoney(r.pv,2):"—"}</td>
          </tr>))}</tbody>
      </table>
    </div>
    <div className="text-xs" style={{color:"#8A7A6A"}}>Cost per visit is the land cost divided by Placer visits.  A high number is not a verdict on the park; open space and detention areas are not meant to draw visits.  It is a starting question for any park that is also carrying backlog.</div>
  </div>);
}

function CapAda(P){
  const {ada,adaOpen,adaCost}=P;
  const [sort,setSort]=useState({key:"cost",dir:-1});
  const rows=[...ada].sort((a,b)=>{const g=r=>sort.key==="name"?r.location:sort.key==="items"?(r.items_2025||0):sort.key==="open"?(r.remaining||0):sort.key==="p1"?(r.p1_open||0):sort.key==="pct"?((r.completed||0)/Math.max(1,r.items_2025||0)):(parseFloat(r.remaining_cost)||0);const A=g(a),B=g(b);return (A<B?-1:A>B?1:0)*sort.dir;});
  const th=(key,label,right)=><CapTh right={right} onClick={()=>setSort(s=>({key,dir:s.key===key?-s.dir:(key==="name"?1:-1)}))} active={sort.key===key} dir={sort.dir}>{label}</CapTh>;
  const tot=ada.reduce((s,r)=>s+(r.items_2025||0),0), done=ada.reduce((s,r)=>s+(r.completed||0),0), p1=ada.reduce((s,r)=>s+(r.p1_open||0),0);
  return (<div className="space-y-3">
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <CapTile label="Barriers identified" value={tot.toLocaleString()} sub="2025 transition plan"/>
      <CapTile label="Completed" value={done.toLocaleString()} sub={`${tot?Math.round(done/tot*100):0}% of the plan`} color="#4A6B00"/>
      <CapTile label="Open" value={adaOpen.toLocaleString()} sub={`${p1} priority 1`} color="#E35205"/>
      <CapTile label="Estimated to finish" value={capMoneyK(adaCost)} sub="2025 cost estimates" color="#5C462B"/>
    </div>
    <div className="rounded overflow-hidden" style={capCard}>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:"13px"}}>
        <thead><tr style={capThead}>{th("name","Location")}{th("items","Barriers",true)}{th("pct","Done",true)}{th("open","Open",true)}{th("p1","P1 open",true)}{th("cost","Remaining cost",true)}<CapTh>Status</CapTh></tr></thead>
        <tbody>{rows.map(r=>(
          <tr key={r.id} style={{borderTop:"1px solid rgba(92,70,43,0.08)"}}>
            <td style={capTd(false,{fontWeight:600,color:"#3d2b1a"})}>{r.location}</td>
            <td style={capTd(true)}>{r.items_2025}</td>
            <td style={capTd(true)}>{r.items_2025?Math.round((r.completed||0)/r.items_2025*100)+"%":"—"}</td>
            <td style={capTd(true,{fontWeight:700,color:r.remaining>30?"#E35205":undefined})}>{r.remaining}</td>
            <td style={capTd(true)}>{r.p1_open}</td>
            <td style={capTd(true)}>{capMoney(r.remaining_cost)}</td>
            <td style={capTd(false,{color:"#6B5744"})}>{r.status}</td>
          </tr>))}</tbody>
      </table>
    </div>
    <div className="text-xs" style={{color:"#8A7A6A"}}>Open ADA items feed the framework score (20% weight).  Finishing a location's barriers raises its score and moves it down the list, which is the point.</div>
  </div>);
}

function CapReview(P){
  const {cfg,curFY,saveConfig,openItems,thisYear,staleCount,goto,parks,scored}=P;
  const key=`review_${curFY}`;
  const steps=[
    ["inventory","Walk the inventory: every asset still exists, new ones added, removed ones marked removed with a reason"],
    ["condition","Rate condition on every asset (at least everything not rated in three years), with the date"],
    ["placer","Reload Placer visits and population for every park"],
    ["ada","Reload open ADA counts from the transition plan"],
    ["history","Enter the year's completed capital projects in Capital History, marking new construction"],
    ["acre","Enter the land maintenance cost and parks FTEs for the year on Cost per Acre"],
    ["fleet","Update mileage, repairs and downtime on every vehicle"],
    ["weights","Review framework weights and criticality rules with the parks director"],
    ["board","Print State of our Assets and take it to the board"],
  ];
  const state=(cfg[key]&&typeof cfg[key]==="object")?cfg[key]:{};
  async function toggle(k){const next={...state,[k]:state[k]?null:{done:new Date().toISOString().slice(0,10),by:P.staffName}};Object.keys(next).forEach(x=>{if(!next[x])delete next[x];});await saveConfig(key,next);}
  const unscored=scored.filter(p=>p.kind==="park"&&!CIF_CATS.filter(c=>!c.computed).some(c=>p[c.field]!==null&&p[c.field]!==undefined)).length;
  const doneCount=steps.filter(([k])=>state[k]).length;
  return (<div className="space-y-3">
    <div className="rounded p-4" style={capCard}>
      <div className="text-sm font-bold" style={{color:"#3d2b1a"}}>Annual review, FY {curFY}: {doneCount} of {steps.length} done</div>
      <div className="text-xs mt-1 mb-3" style={{color:"#6B5744"}}>Finance officers recommend condition ratings every one to three years and a full plain language asset report every three.  The reserve study world does a site visit every three years and a desk update every year in between.  This list is the desk update; do the full walk every third year.</div>
      {steps.map(([k,label])=>(
        <label key={k} className="flex items-start gap-2 text-xs mb-2" style={{color:state[k]?"#4A6B00":"#3d2b1a"}}>
          <input type="checkbox" checked={!!state[k]} onChange={()=>toggle(k)} className="mt-0.5"/>
          <span><span style={{textDecoration:state[k]?"line-through":"none"}}>{label}</span>{state[k]&&<span style={{color:"#A09080"}}> · {state[k].done}{state[k].by?` by ${state[k].by}`:""}</span>}</span>
        </label>))}
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <CapTile label="Condition not rated in 3 yrs" value={String(staleCount)} sub={`of ${openItems.length} open assets`} color={staleCount>0?"#8A5E00":"#4A6B00"} onClick={()=>goto("hotlist")}/>
      <CapTile label="Parks without a framework score" value={String(unscored)} sub={`of ${parks.length}`} color={unscored>0?"#8A5E00":"#4A6B00"} onClick={()=>goto("assets")}/>
      <CapTile label="Assets with no replacement cost" value={String(openItems.filter(it=>!(parseFloat(it.repl_cost)>0)).length)} sub="not counted in any total" color="#5C462B" onClick={()=>goto("hotlist")}/>
      <CapTile label="Assets with no useful life" value={String(openItems.filter(it=>!(it.useful_life>0)).length)} sub="requirement assumes 25 years for these" color="#5C462B"/>
    </div>
  </div>);
}

// ─── Staff PIN Admin ──────────────────────────────────────────────────────────
function StaffPinAdmin({db, staffName}) {
  const [pins,    setPins]    = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy,    setBusy]    = useState(null);
  const [msg,     setMsg]     = useState("");

  async function load() {
    setLoading(true);
    const {data,error} = await db.from("staff_pins").select("staff_name,created_at,updated_at").order("staff_name");
    if(!error && data) setPins(data);
    setLoading(false);
  }
  useEffect(()=>{ load(); }, []);

  async function resetPin(name) {
    if(!window.confirm(`Reset PIN for ${name}? They will be prompted to create a new one on next login.`)) return;
    setBusy(name); setMsg("");
    const {error} = await db.from("staff_pins").delete().eq("staff_name", name);
    if(error) setMsg("Error: " + error.message);
    else { setMsg(`PIN reset for ${name}. They can set a new one on next login.`); await load(); }
    setBusy(null);
  }

  const CARD = {background:"#ffffff",borderRadius:"4px",border:"1px solid rgba(92,70,43,0.09)"};

  return (
    <div className="space-y-4">
      <div className="p-4" style={CARD}>
        <div className="font-bold text-sm mb-1" style={{color:"#5C462B"}}>Staff Access</div>
        <div className="text-xs" style={{color:"#A09080"}}>
          Staff PINs are set by each person on first login. Use Reset to clear a PIN — the staff member will be prompted to create a new one next time they sign in.
        </div>
      </div>
      {msg&&<div className="px-4 py-2 text-xs rounded" style={{background:"rgba(132,189,0,0.08)",color:"#4A6B00",border:"1px solid rgba(132,189,0,0.2)"}}>{msg}</div>}
      <div style={CARD}>
        <div className="px-4 py-2.5" style={{borderBottom:"1px solid rgba(92,70,43,0.09)"}}>
          <div className="text-xs font-bold uppercase" style={{letterSpacing:"0.10em",color:"#5C462B"}}>
            {loading ? "Loading..." : `${pins.length} staff with PINs set`}
          </div>
        </div>
        {!loading && pins.length === 0 && (
          <div className="p-6 text-center text-sm" style={{color:"#A09080"}}>No PINs set yet. Staff create their PIN on first login.</div>
        )}
        {pins.map(p=>(
          <div key={p.staff_name} className="flex items-center justify-between px-4 py-3 border-t" style={{borderColor:"rgba(92,70,43,0.06)"}}>
            <div>
              <div className="text-sm font-semibold" style={{color:"#5C462B",textTransform:"capitalize"}}>{p.staff_name}</div>
              <div className="text-xs mt-0.5" style={{color:"#A09080"}}>Set {p.updated_at ? new Date(p.updated_at).toLocaleDateString() : "—"}</div>
            </div>
            <button onClick={()=>resetPin(p.staff_name)} disabled={busy===p.staff_name}
              className="text-xs font-semibold px-3 py-1.5 rounded border transition disabled:opacity-40"
              style={{color:"#E35205",borderColor:"rgba(227,82,5,0.3)",background:"#fff"}}>
              {busy===p.staff_name ? "Resetting…" : "Reset PIN"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}


function AllocationCalculator({programs, staffName, isManager, onApplied=null}) {
  const [season, setSeason]       = useState("all");
  const [year,   setYear]         = useState("all");
  const [acSearch, setAcSearch]   = useState("");
  const [which,  setWhich]        = useState("budgeted");
  const [costLines, setCostLines] = useState([{desc:"",amount:"",category:"other1"}]);
  const [mode,   setMode]         = useState("enrollment");
  const [selected, setSelected]   = useState({});
  const [weights,  setWeights]    = useState({});
  const [result,   setResult]     = useState(null);
  const [applying, setApplying]   = useState(false);
  const [applyStatus, setApplyStatus] = useState({});
  const [err, setErr]             = useState("");

  const CATEGORIES = [
    {id:"other1",      label:"Other Cost 1"},
    {id:"other2",      label:"Other Cost 2"},
    {id:"personnel",   label:"Personnel"},
    {id:"contractuals",label:"Contractuals"},
    {id:"commodities", label:"Commodities"},
  ];
  const getField = (category) => (which === "budgeted" ? "ant_" : "act_") + category;
  const myPrograms = isManager
    ? programs.filter(p=>!p.is_archived)
    : programs.filter(p=>!p.is_archived && p.staff_name === staffName);
  const filtered = myPrograms.filter(p =>
    (season === "all" || p.season === season) &&
    (year   === "all" || p.year   === year) &&
    (!acSearch || p.name.toLowerCase().includes(acSearch.toLowerCase()))
  );
  const allSeasons = [...new Set(myPrograms.map(p=>p.season).filter(Boolean))].sort();
  const allYears   = [...new Set(myPrograms.map(p=>p.year).filter(Boolean))].sort().reverse();
  const px = which === "budgeted" ? "ant_" : "act_";
  const toggleProg = id => { setSelected(s=>({...s,[id]:!s[id]})); setResult(null); setApplyStatus({}); };
  const selAll  = () => { setSelected(Object.fromEntries(filtered.map(p=>[p.id,true]))); setResult(null); setApplyStatus({}); };
  const selNone = () => { setSelected({}); setResult(null); setApplyStatus({}); };
  const selectedProgs = filtered.filter(p=>selected[p.id]);
  const totalCost = costLines.reduce((a,l)=>a+(parseFloat(l.amount)||0), 0);
  const budgetLabel = which === "budgeted" ? "Budgeted" : "Actuals";

  function calculate() {
    setErr("");
    if(totalCost <= 0)           { setErr("Enter a cost amount."); return; }
    if(selectedProgs.length < 2) { setErr("Select at least 2 programs."); return; }
    let rows = [];
    if(mode === "enrollment") {
      const enrs     = selectedProgs.map(p=>parseFloat(p[px+"enrollment"])||0);
      const totalEnr = enrs.reduce((a,b)=>a+b,0);
      if(totalEnr===0) { setErr("No enrollment data. Try Equal Split or Manual Weights."); return; }
      rows = selectedProgs.map((p,i)=>({id:p.id,name:p.name,area:p.area,pct:enrs[i]/totalEnr}));
    } else if(mode === "equal") {
      rows = selectedProgs.map(p=>({id:p.id,name:p.name,area:p.area,pct:1/selectedProgs.length}));
    } else {
      const wts    = selectedProgs.map(p=>parseFloat(weights[p.id])||0);
      const totalWt = wts.reduce((a,b)=>a+b,0);
      if(totalWt===0) { setErr("Enter at least one weight."); return; }
      rows = selectedProgs.map((p,i)=>({id:p.id,name:p.name,area:p.area,pct:wts[i]/totalWt}));
    }
    const activeCostLines = costLines.filter(l=>parseFloat(l.amount)>0);
    const rowsWithAmounts = rows.map(row=>({
      ...row,
      lines: activeCostLines.map(line=>({
        desc:line.desc, category:line.category, field:getField(line.category),
        amount:Math.round(row.pct * parseFloat(line.amount) * 100) / 100,
      })),
      totalAmount: activeCostLines.reduce((a,line)=>a+Math.round(row.pct*parseFloat(line.amount)*100)/100, 0),
    }));
    activeCostLines.forEach((line,li)=>{
      const lineTotal = parseFloat(line.amount);
      const sumExLast = rowsWithAmounts.slice(0,-1).reduce((a,r)=>a+r.lines[li].amount,0);
      rowsWithAmounts[rowsWithAmounts.length-1].lines[li].amount = Math.round((lineTotal-sumExLast)*100)/100;
    });
    setResult({rows:rowsWithAmounts, totalCost, costLines:activeCostLines, mode});
    setApplyStatus({});
  }

  async function applyAlloc() {
    if(!result) return;
    setApplying(true); setErr("");
    const db = supabase;
    const status = {};
    for(const row of result.rows) {
      try {
        const prog = programs.find(p=>p.id===row.id);
        const update = {};
        for(const line of row.lines) {
          const existing = parseFloat(prog?.[line.field])||0;
          update[line.field] = Math.round((existing + line.amount)*100)/100;
        }
        const {error:e} = await db.from("programs").update(update).eq("id",row.id);
        status[row.id] = e ? "error" : "ok";
        if(e) setErr(prev=>prev+(prev?"\n":"")+row.name+": "+e.message);
      } catch(ex) { status[row.id] = "error"; }
    }
    setApplyStatus(status);
    if(onApplied){ try{ await onApplied(); } catch(ex){} }
    setApplying(false);
  }

  const appliedCount = Object.values(applyStatus).filter(v=>v==="ok").length;

  return(
    <div className="space-y-5">
      <div className="rounded p-4" style={{background:"rgba(0,169,206,0.05)",border:"1px solid rgba(0,169,206,0.2)"}}>
        <div className="text-xs font-bold uppercase mb-1" style={{letterSpacing:"0.10em",color:"#00A9CE"}}>What this does</div>
        <p className="text-xs leading-relaxed" style={{color:"#5C462B"}}>Split shared costs across multiple programs. Each cost line can go to a different field. Results add to existing values on each program record.</p>
      </div>

      {/* Step 1 */}
      <div className="rounded" style={{border:"1px solid rgba(92,70,43,0.15)"}}>
        <div className="px-4 py-2.5 text-xs font-bold uppercase" style={{letterSpacing:"0.10em",color:"#5C462B",background:"#F0EBE3",borderBottom:"1px solid rgba(92,70,43,0.12)"}}>Step 1 - Select Programs</div>
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Budget Type</label>
              <select value={which} onChange={e=>{setWhich(e.target.value);setResult(null);}} className="w-full text-sm rounded border border-slate-200 px-3 py-2 bg-white">
                <option value="budgeted">Budgeted</option>
                <option value="actual">Actuals</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Season</label>
              <select value={season} onChange={e=>{setSeason(e.target.value);setResult(null);}} className="w-full text-sm rounded border border-slate-200 px-3 py-2 bg-white">
                <option value="all">All Seasons</option>
                {allSeasons.map(s=><option key={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Fiscal Year</label>
              <select value={year} onChange={e=>{setYear(e.target.value);setResult(null);}} className="w-full text-sm rounded border border-slate-200 px-3 py-2 bg-white">
                <option value="all">All Years</option>
                {allYears.map(y=><option key={y}>{y}</option>)}
              </select>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-600">Programs to split between</label>
              <div className="flex gap-3">
                <button onClick={selAll}  className="text-xs underline" style={{color:"#00A9CE",background:"none",border:"none"}}>All</button>
                <button onClick={selNone} className="text-xs underline" style={{color:"#A09080",background:"none",border:"none"}}>None</button>
              </div>
            </div>
            {filtered.length===0
              ? <div className="text-xs text-center py-4" style={{color:"#A09080"}}>No programs match this filter.</div>
              : <div>
                  <input
                    className="w-full rounded border border-slate-200 px-3 py-1.5 text-sm mb-2 focus:outline-none focus:ring-2"
                    placeholder="Search programs..."
                    autoComplete="off"
                    value={acSearch} onChange={e=>setAcSearch(e.target.value)}/>
                  <div className="border border-slate-200 rounded overflow-hidden divide-y divide-slate-100 max-h-52 overflow-y-auto">
                  {filtered.map(p=>(
                    <label key={p.id} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-slate-50">
                      <input type="checkbox" checked={!!selected[p.id]} onChange={()=>toggleProg(p.id)} className="shrink-0"/>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold truncate" style={{color:"#5C462B"}}>{p.name}</div>
                        <div className="text-xs" style={{color:"#A09080"}}>{p.area} - {p.season} - Enr: {p[px+"enrollment"]||"--"}</div>
                      </div>
                      {mode==="manual"&&selected[p.id]&&(
                        <input type="number" value={weights[p.id]||""} onChange={e=>setWeights(w=>({...w,[p.id]:e.target.value}))}
                          placeholder="wt" onClick={e=>e.stopPropagation()}
                          className="w-16 text-xs text-center rounded border border-slate-200 px-2 py-1"
                          style={{MozAppearance:"textfield"}}/>
                      )}
                    </label>
                  ))}
                </div>
                </div>
            }
            <div className="text-xs mt-1" style={{color:"#A09080"}}>{selectedProgs.length} selected</div>
          </div>
        </div>
      </div>

      {/* Step 2 */}
      <div className="rounded" style={{border:"1px solid rgba(92,70,43,0.15)"}}>
        <div className="px-4 py-2.5 text-xs font-bold uppercase" style={{letterSpacing:"0.10em",color:"#5C462B",background:"#F0EBE3",borderBottom:"1px solid rgba(92,70,43,0.12)"}}>Step 2 - Cost Lines & Split Method</div>
        <div className="p-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-2">Cost lines</label>
            {costLines.map((line,i)=>(
              <div key={`cl-${i}`} className="mb-3 p-3 rounded" style={{background:"rgba(92,70,43,0.03)",border:"1px solid rgba(92,70,43,0.08)"}}>
                <div className="flex gap-2 items-center mb-2">
                  <input type="text" value={line.desc} onChange={e=>{const n=[...costLines];n[i]={...n[i],desc:e.target.value};setCostLines(n);}}
                    placeholder="Description" className="flex-1 text-sm rounded border border-slate-200 px-3 py-2"/>
                  <input type="number" value={line.amount} onChange={e=>{const n=[...costLines];n[i]={...n[i],amount:e.target.value};setCostLines(n);setResult(null);}}
                    placeholder="$0.00" min={0} className="w-28 text-sm rounded border border-slate-200 px-3 py-2 font-mono"
                    style={{MozAppearance:"textfield"}}/>
                  {costLines.length>1&&<button onClick={()=>{setCostLines(costLines.filter((_,j)=>j!==i));setResult(null);}}
                    className="text-xs font-bold px-1 shrink-0" style={{color:"#E35205",background:"none",border:"none"}}>x</button>}
                </div>
                <div className="flex gap-1.5 flex-wrap items-center">
                  <span className="text-xs mr-1" style={{color:"#A09080"}}>to {budgetLabel}:</span>
                  {CATEGORIES.map(cat=>(
                    <button key={cat.id} onClick={()=>{const n=[...costLines];n[i]={...n[i],category:cat.id};setCostLines(n);}}
                      className="px-2.5 py-1 text-xs font-semibold rounded border transition"
                      style={line.category===cat.id?{background:"#5C462B",color:"#fff",borderColor:"#5C462B"}:{background:"#fff",color:"#A09080",borderColor:"rgba(92,70,43,0.25)"}}>
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between">
              <button onClick={()=>setCostLines([...costLines,{desc:"",amount:"",category:"other1"}])}
                className="text-xs font-semibold" style={{color:"#00A9CE",background:"none",border:"none"}}>+ Add cost line</button>
              {totalCost>0&&<div className="text-sm font-bold" style={{color:"#5C462B"}}>Total: {dollar(totalCost)}</div>}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">Split method</label>
            <div className="flex gap-2">
              {[["enrollment","By Enrollment"],["equal","Equal Split"],["manual","Manual Weights"]].map(([val,lbl])=>(
                <button key={val} onClick={()=>{setMode(val);setResult(null);}}
                  className="flex-1 py-1.5 text-xs font-bold rounded border transition"
                  style={mode===val?{background:"#5C462B",color:"#fff",borderColor:"#5C462B"}:{background:"#fff",color:"#A09080",borderColor:"rgba(92,70,43,0.2)"}}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          {err&&<div className="text-xs px-3 py-2 rounded" style={{background:"#FDF0E6",color:"#E35205"}}>{err}</div>}
          <button onClick={calculate} disabled={selectedProgs.length<2||totalCost<=0}
            className="px-4 py-2 text-sm font-bold rounded text-white disabled:opacity-40" style={{background:"#00A9CE"}}>
            Calculate
          </button>
        </div>
      </div>

      {/* Step 3 */}
      {result&&(
        <div className="rounded" style={{border:"1px solid rgba(92,70,43,0.15)"}}>
          <div className="px-4 py-2.5 text-xs font-bold uppercase" style={{letterSpacing:"0.10em",color:"#5C462B",background:"#F0EBE3",borderBottom:"1px solid rgba(92,70,43,0.12)"}}>Step 3 - Review & Apply</div>
          <div className="p-4 space-y-3">
            <div className="border border-slate-200 rounded overflow-hidden overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr style={{background:"#F0EBE3"}}>
                    <th className="px-3 py-2 text-left font-bold uppercase" style={{letterSpacing:"0.08em",color:"#A09080"}}>Program</th>
                    <th className="px-3 py-2 text-right font-bold uppercase" style={{letterSpacing:"0.08em",color:"#A09080"}}>Share</th>
                    {result.costLines.map((line,i)=>(
                      <th key={`th-${i}`} className="px-3 py-2 text-right font-bold uppercase whitespace-nowrap" style={{letterSpacing:"0.08em",color:"#A09080"}}>
                        {line.desc||"Line "+(i+1)}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right font-bold uppercase" style={{letterSpacing:"0.08em",color:"#A09080"}}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map(row=>(
                    <tr key={row.id} className="border-t border-slate-100">
                      <td className="px-3 py-2.5 font-semibold" style={{color:"#5C462B"}}>{row.name}</td>
                      <td className="px-3 py-2.5 text-right" style={{color:"#A09080"}}>{Math.round(row.pct*100)}%</td>
                      {row.lines.map((line,i)=>(
                        <td key={`td-${i}`} className="px-3 py-2.5 text-right font-mono font-semibold"
                          style={{color:applyStatus[row.id]==="ok"?"#84BD00":applyStatus[row.id]==="error"?"#E35205":"#5C462B"}}>
                          {dollar(line.amount)}
                        </td>
                      ))}
                      <td className="px-3 py-2.5 text-right font-mono font-bold" style={{color:applyStatus[row.id]==="ok"?"#84BD00":applyStatus[row.id]==="error"?"#E35205":"#5C462B"}}>
                        {dollar(row.totalAmount)}
                        {applyStatus[row.id]==="ok"&&<span className="ml-1">✓</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {appliedCount>0&&(
              <div className="text-xs font-semibold px-3 py-2 rounded" style={{background:"rgba(132,189,0,0.08)",color:"#4A6B00"}}>
                Applied to {appliedCount} of {result.rows.length} programs.
              </div>
            )}
            <button onClick={applyAlloc} disabled={applying||appliedCount===result.rows.length}
              className="px-4 py-2 text-sm font-bold rounded text-white disabled:opacity-40" style={{background:"#84BD00"}}>
              {applying?"Applying...":appliedCount===result.rows.length?"Applied":"Apply to Programs"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}



function ClubhouseAllocationTool({db,programs,staffName,onApplied=null}){
  const SITES = [
    "Country Meadows","Ivy Hall","Kildeer","Kilmer","Longfellow",
    "Meridian","Prairie","Pritchett","Tripp","Willow Grove",
  ];
  // Default to the current fiscal year so every site maps to the same year's record
  const thisFY=(()=>{const d=new Date();const y=d.getMonth()>=DISTRICT_CONFIG.fyStartMonth?d.getFullYear():d.getFullYear()-1;return `${String(y).slice(-2)}-${String(y+1).slice(-2)}`;})();

  const [season,setSeason]   = useState("all");
  const [year,setYear]       = useState(YEARS.includes(thisFY)?thisFY:"all");
  const [which,setWhich]     = useState("budgeted");
  const [mode,setMode]       = useState("enrollment"); // "enrollment"|"manual"
  const [catTotals,setCatTotals] = useState(Object.fromEntries(CB_COST_CATEGORIES.map(c=>[c,""])));
  // siteMap: site name → program id (user picks or auto-maps)
  const [siteMap,setSiteMap] = useState(Object.fromEntries(SITES.map(s=>[s,""])));
  // siteBasis: site name → enrollment count or manual %
  const [siteBasis,setSiteBasis] = useState(Object.fromEntries(SITES.map(s=>[s,""])));
  const [result,setResult]   = useState(null);
  const [applying,setApplying] = useState(false);
  const [applyStatus,setApplyStatus] = useState({});
  const [lastApplied,setLastApplied] = useState(null);
  const [showLastSaved,setShowLastSaved] = useState(false);
  const [showOverwriteWarning,setShowOverwriteWarning] = useState(false);
  const [err,setErr]         = useState("");

  // Find any previously saved snapshot across all clubhouse programs
  const savedSnapshots = useMemo(()=>{
    const snaps=[];
    programs.filter(p=>p.area==="Clubhouse"&&!p.is_archived&&(year==="all"||toFY(p.year)===year)).forEach(p=>{
      const snap=which==="budgeted"?p.clubhouse_alloc:p.clubhouse_alloc_act;
      if(snap&&snap.appliedAt) snaps.push({site:p.name+(year==="all"?` (FY ${toFY(p.year)})`:""),prog:p,snap});
    });
    return snaps.sort((a,b)=>new Date(b.snap.appliedAt)-new Date(a.snap.appliedAt));
  },[programs,which,year]);

  const px       = which==="budgeted" ? "ant_" : "act_";
  const feeField = which==="budgeted" ? "ant_clubhouse_fee" : "act_clubhouse_fee";
  const allocField = which==="budgeted" ? "clubhouse_alloc" : "clubhouse_alloc_act";

  // Clubhouse programs for selected period
  const clubhouseProgs = useMemo(()=>
    programs.filter(p=>
      !p.is_archived &&
      p.area==="Clubhouse" &&
      (season==="all"||p.season===season) &&
      (year==="all"||toFY(p.year)===year)
    ).sort((a,b)=>a.name.localeCompare(b.name))
  ,[programs,season,year]);

  // Auto-map: match site names to programs, pull enrollment from program record
  // Prefers most-recent FY when multiple seasons exist for a site
  function autoMap(){
    const newMap={...siteMap};
    const newBasis={...siteBasis};
    SITES.forEach(site=>{
      const matches=clubhouseProgs.filter(p=>
        p.name.toLowerCase().includes(site.toLowerCase())
      );
      // Pick the record with the highest FY year value (most recent)
      const match=matches.sort((a,b)=>{
        const ay=parseInt(a.year)||0;
        const by=parseInt(b.year)||0;
        return by-ay;
      })[0];
      if(match){
        newMap[site]=match.id;
        if(mode==="enrollment"){
          const enr=match[px+"enrollment"]||match.act_enrollment||match.ant_enrollment||"";
          newBasis[site]=enr?String(enr):"";
        }
      }
    });
    setSiteMap(newMap);
    setSiteBasis(newBasis);
    setResult(null);
    setApplyStatus({});
  }

  const grandTotal  = Object.values(catTotals).reduce((a,v)=>a+(parseFloat(v)||0),0);
  const totalBasis  = Object.values(siteBasis).reduce((a,v)=>a+(parseFloat(v)||0),0);
  const mappedCount = SITES.filter(s=>siteMap[s]).length;
  // Sites that have a number entered but no program record picked.  Their share would
  // be calculated and then silently dropped, so Apply is blocked until this is fixed.
  const unmappedWithBasis = SITES.filter(s=>!siteMap[s] && (parseFloat(siteBasis[s])||0)>0);
  const pctValid    = mode==="manual" && Math.abs(totalBasis-100)<0.5;
  const enrValid    = mode==="enrollment" && totalBasis>0;
  const canCalc     = grandTotal>0 && (pctValid||enrValid) && mappedCount>0;

  function calculate(){
    setErr("");
    // Build per-site weight
    const weights={};
    SITES.forEach(s=>{
      weights[s] = mode==="enrollment"
        ? (totalBasis>0?(parseFloat(siteBasis[s])||0)/totalBasis:0)
        : (parseFloat(siteBasis[s])||0)/100;
    });

    // Allocate each category
    const alloc={};
    SITES.forEach(s=>{
      alloc[s]={};
      CB_COST_CATEGORIES.forEach(cat=>{
        alloc[s][cat]=Math.round((parseFloat(catTotals[cat])||0)*weights[s]);
      });
      alloc[s].total=CB_COST_CATEGORIES.reduce((sum,cat)=>sum+(alloc[s][cat]||0),0);
    });

    // Fix rounding: make sure mapped sites sum to grandTotal exactly
    const mappedSites=SITES.filter(s=>siteMap[s]);
    if(mappedSites.length>0){
      const distributed=mappedSites.reduce((sum,s)=>sum+alloc[s].total,0);
      const diff=Math.round(grandTotal)-distributed;
      if(diff!==0){
        // Apply rounding remainder to the site with the largest share
        const biggest=mappedSites.reduce((a,b)=>weights[a]>=weights[b]?a:b);
        alloc[biggest].total+=diff;
        const bigCat=CB_COST_CATEGORIES.reduce((a,b)=>
          (parseFloat(catTotals[b])||0)>=(parseFloat(catTotals[a])||0)?b:a,
          CB_COST_CATEGORIES[0]);
        alloc[biggest][bigCat]+=diff;
      }
    }
    setResult({weights,alloc,grandTotal});
    setApplyStatus({});
  }

  // Check if any mapped site already has a non-zero fee saved
  const sitesWithExistingFee = result ? SITES.filter(s=>{
    const prog=programs.find(p=>p.id===siteMap[s]);
    return prog && prog[feeField] && prog[feeField]>0;
  }) : [];

  async function applyAll(force=false){
    if(!result) return;
    if(unmappedWithBasis.length>0){
      setErr(unmappedWithBasis.join(", ")+": a number is entered but no program record is selected in Step 3.  Pick the program record (or clear the number) and Calculate again.");
      return;
    }
    // Warn before overwriting existing values
    if(!force && sitesWithExistingFee.length>0){
      setShowOverwriteWarning(true);
      return;
    }
    setShowOverwriteWarning(false);
    setApplying(true);
    setErr("");
    const status={};
    const now=new Date().toISOString();

    for(const site of SITES){
      const progId=siteMap[site];
      if(!progId){status[site]="skipped";continue;}
      const fee=result.alloc[site].total;
      const snapshot={
        catTotals,siteBasis,mode,which,season,year,
        weight:(result.weights[site]*100).toFixed(1)+"%",
        appliedAt:now,appliedBy:staffName,siteTotal:fee,
      };
      try{
        const {error:e}=await db.from("programs")
          .update({[feeField]:fee,[allocField]:snapshot})
          .eq("id",progId);
        status[site]=e?"error":"ok";
        if(e) setErr(prev=>prev+(prev?"\n":"")+site+": "+e.message);
      } catch(ex){
        status[site]="error";
      }
    }
    setApplyStatus(status);
    setLastApplied(now);
    setShowLastSaved(true);
    // Reload programs so the new fees show on the program records and in the panel above right away
    if(onApplied){ try{ await onApplied(); } catch(ex){} }
    setApplying(false);
  }

  const appliedCount=Object.values(applyStatus).filter(v=>v==="ok").length;
  const errorCount=Object.values(applyStatus).filter(v=>v==="error").length;

  return(
    <div className="p-5 space-y-6">

      {/* Header */}
      <div className="rounded p-5 text-white" style={{background:"#00A9CE"}}>
        <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{color:"#ffffff"}}>Clubhouse</div>
        <div className="text-xl font-black mb-1">Cost Allocation Tool</div>
        <p className="text-sm opacity-80">Enter district-wide cost totals, then weight each site by enrollment (or a custom %). The tool calculates each site's share and applies the allocated fee directly to each program record.</p>
      </div>

      {err&&(
        <div className="px-4 py-3 rounded text-sm text-red-700 bg-red-50 border border-red-200">
          <div className="font-bold mb-1">⚠ Some sites failed to save</div>
          <div className="text-xs whitespace-pre-wrap">{err}</div>
        </div>
      )}

      {/* Last saved snapshot */}
      {savedSnapshots.length>0&&(
        <div className="bg-white rounded border border-slate-100 shadow-sm overflow-hidden">
          <button onClick={()=>setShowLastSaved(v=>!v)}
            className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-slate-50 transition">
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-slate-700">
                {showLastSaved?"▾":"▸"} Last Applied Allocation ({which==="budgeted"?"Budgeted":"Actual"})
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Applied {new Date(savedSnapshots[0].snap.appliedAt).toLocaleString()} by {savedSnapshots[0].snap.appliedBy||"unknown"}
              </div>
            </div>
            <span className="text-xs px-2 py-1 rounded-full font-semibold" style={{background:"#EEF5E0",color:"#4A6B00"}}>
              {savedSnapshots.length} site{savedSnapshots.length!==1?"s":""} on record
            </span>
          </button>
          {showLastSaved&&(
            <div className="border-t border-slate-100 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                  <th className="px-4 py-2 text-left font-semibold">Site Program</th>
                  <th className="px-4 py-2 text-center font-semibold">Weight</th>
                  <th className="px-4 py-2 text-right font-semibold">Allocated Fee</th>
                  <th className="px-4 py-2 text-center font-semibold">Period</th>
                  <th className="px-4 py-2 text-right font-semibold">Applied</th>
                </tr></thead>
                <tbody>{savedSnapshots.map(({site,prog,snap},i)=>(
                  <tr key={prog.id} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"}`}>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{site}</td>
                    <td className="px-4 py-2.5 text-center font-mono text-xs text-slate-700">{snap.weight||"—"}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-800">
                      ${(snap.siteTotal||0).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-center text-xs text-slate-700">
                      {snap.season!=="all"?snap.season:"All Seasons"} {snap.year!=="all"?`FY ${snap.year}`:"All Years"}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs text-slate-500">
                      {new Date(snap.appliedAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}</tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50">
                    <td className="px-4 py-2.5 font-bold text-slate-800" colSpan={2}>Total across all sites</td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold">
                      ${savedSnapshots.reduce((sum,{snap})=>sum+(snap.siteTotal||0),0).toLocaleString()}
                    </td>
                    <td colSpan={2}/>
                  </tr>
                </tfoot>
              </table>
              <div className="px-5 py-3 border-t border-slate-100 text-xs text-slate-500">
                This shows the most recent allocation applied to each site program.  Entering costs and hitting Calculate above will NOT overwrite these values — only the Apply button does.
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 1 — Period + Type */}
      <div className="bg-white rounded border border-slate-100 shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 bg-slate-50">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-700">Step 1 — Select Period & Type</div>
        </div>
        <div className="p-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Season</label>
            <select value={season} onChange={e=>{setSeason(e.target.value);setResult(null);setApplyStatus({});}}
              className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="all">All Seasons</option>
              {SEASONS.map(s=><option key={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Fiscal Year</label>
            <select value={year} onChange={e=>{setYear(e.target.value);setResult(null);setApplyStatus({});}}
              className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="all">All Years</option>
              {YEARS.map(y=><option key={y} value={y}>{`FY ${y}`}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Apply To</label>
            <select value={which} onChange={e=>{setWhich(e.target.value);setApplyStatus({});}}
              className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="budgeted">Budgeted Costs</option>
              <option value="actuals">Actual Costs</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Weight By</label>
            <select value={mode} onChange={e=>{setMode(e.target.value);setSiteBasis(Object.fromEntries(SITES.map(s=>[s,""])));setResult(null);}}
              className="w-full text-sm rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="enrollment">Enrollment</option>
              <option value="manual">Manual %</option>
            </select>
          </div>
        </div>
        <div className="px-5 pb-5 flex items-center gap-3 flex-wrap">
          <button onClick={autoMap} disabled={clubhouseProgs.length===0}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-blue-200 text-blue-600 hover:bg-blue-50 disabled:opacity-40 transition">
            ↺ Auto-map & pull enrollment from program records
          </button>
          {lastApplied&&<span className="text-xs text-slate-700">Last applied {new Date(lastApplied).toLocaleString()}</span>}
          {clubhouseProgs.length===0&&(
            <span className="text-xs  font-medium">⚠ No Clubhouse programs found for this period</span>
          )}
        </div>
      </div>

      {/* Step 2 — Cost Totals */}
      <div className="bg-white rounded border border-slate-100 shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 bg-slate-50">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-700">
            Step 2 — District-Wide {which==="budgeted"?"Budgeted":"Actual"} Cost Totals
          </div>
          <div className="text-xs text-slate-700 mt-0.5">Enter the combined total for all sites — the tool splits by enrollment weight</div>
        </div>
        <div className="p-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {CB_COST_CATEGORIES.map(cat=>(
              <div key={cat}>
                <label className="block text-xs text-slate-700 mb-1">{cat}</label>
                <input type="number" min={0} value={catTotals[cat]}
                  onChange={e=>setCatTotals(t=>({...t,[cat]:e.target.value}))}
                  placeholder="0" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2"
                  style={{MozAppearance:"textfield"}}/>
              </div>
            ))}
          </div>
          {grandTotal>0&&(
            <div className="mt-3 text-sm font-semibold text-slate-700">
              District Total: <span className="font-semibold font-bold">${Math.round(grandTotal).toLocaleString()}</span>
            </div>
          )}
        </div>
      </div>

      {/* Step 3 — Site Mapping + Weights */}
      <div className="bg-white rounded border border-slate-100 shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-slate-700">
              Step 3 — Map Sites & Enter {mode==="enrollment"?"Enrollment":"Weight %"}
            </div>
            <div className="text-xs text-slate-700 mt-0.5">
              {mode==="enrollment"
                ? "Sites with more enrollment absorb more cost. Use the auto-map button above to pull enrollment from existing program records."
                : "Enter the percentage share for each site. Must total 100%."}
            </div>
          </div>
          <span className="text-xs text-slate-700 shrink-0">{mappedCount}/{SITES.length} mapped</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
              <th className="px-4 py-2 text-left font-semibold">Site</th>
              <th className="px-4 py-2 text-left font-semibold">Program Record</th>
              <th className="px-4 py-2 text-center font-semibold">{mode==="enrollment"?"Enrollment":"Weight %"}</th>
              <th className="px-4 py-2 text-center font-semibold">Share</th>
              <th className="px-4 py-2 text-right font-semibold">Current Fee</th>
            </tr></thead>
            <tbody>{SITES.map((site,i)=>{
              const prog=programs.find(p=>p.id===siteMap[site]);
              const currentFee=prog?prog[feeField]:null;
              const basisVal=parseFloat(siteBasis[site])||0;
              const share=mode==="enrollment"
                ?(totalBasis>0?basisVal/totalBasis:0)
                :basisVal/100;
              const needsMap=!siteMap[site]&&basisVal>0;
              return(
                <tr key={site} className={`border-t border-slate-50 ${needsMap?"bg-red-50":i%2===0?"bg-white":"bg-slate-50/40"}`}>
                  <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">{site}</td>
                  <td className="px-4 py-2.5">
                    <select value={siteMap[site]} onChange={e=>{setSiteMap(m=>({...m,[site]:e.target.value}));setResult(null);}}
                      className={`w-full text-sm rounded border px-2 py-1 bg-white ${needsMap?"border-red-400":"border-slate-200"}`}>
                      <option value="">— not mapped —</option>
                      {clubhouseProgs.map(p=>(
                        <option key={p.id} value={p.id}>{p.name} ({p.season} FY {toFY(p.year)})</option>
                      ))}
                    </select>
                    {needsMap&&<div className="text-xs text-red-600 font-semibold mt-1">⚠ Pick the program record or nothing will be saved for this site</div>}
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <input type="number" min={0} max={mode==="manual"?100:undefined}
                      value={siteBasis[site]}
                      onChange={e=>{setSiteBasis(b=>({...b,[site]:e.target.value}));setResult(null);}}
                      placeholder={mode==="manual"?"0":""} 
                      className="w-20 rounded border border-slate-200 px-2 py-1 text-sm text-center focus:outline-none focus:ring-1"
                      style={{MozAppearance:"textfield"}}/>
                  </td>
                  <td className="px-4 py-2.5 text-center text-xs font-mono text-slate-700">
                    {totalBasis>0||(mode==="manual"&&Math.abs(totalBasis-100)<0.5)
                      ?<span className="font-semibold text-slate-700">{(share*100).toFixed(1)}%</span>
                      :<span className="text-slate-400">—</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right text-xs font-mono text-slate-700">
                    {currentFee!=null&&currentFee>0
                      ?<span className="text-slate-700">${Math.round(currentFee).toLocaleString()}</span>
                      :<span>—</span>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        {mode==="manual"&&(
          <div className="px-4 py-2 border-t border-slate-100 text-xs font-semibold" style={{color:Math.abs(totalBasis-100)<0.5?"#84BD00":"#E35205"}}>
            Total: {totalBasis.toFixed(1)}% {Math.abs(totalBasis-100)<0.5?"✓ Adds to 100%":"— must equal 100%"}
          </div>
        )}
        {mode==="enrollment"&&totalBasis>0&&(
          <div className="px-4 py-2 border-t border-slate-100 text-xs text-slate-700">
            Total enrollment across mapped sites: {Math.round(totalBasis)}
          </div>
        )}
      </div>

      {/* Calculate */}
      <button onClick={calculate} disabled={!canCalc}
        className="w-full py-3 text-sm font-bold rounded text-white disabled:opacity-40 transition"
        style={{background:"#00A9CE"}}>
        {!canCalc&&grandTotal===0?"Enter cost totals to continue":
         !canCalc&&mappedCount===0?"Map at least one site to continue":
         !canCalc&&mode==="manual"?"Percentages must total 100%":
         "Calculate Weighted Allocations →"}
      </button>

      {/* Step 4 — Results + Apply */}
      {result&&(
        <div className="bg-white rounded border border-slate-100 shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50 flex items-center justify-between flex-wrap gap-2">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-700">Step 4 — Review & Apply</div>
            {appliedCount>0&&(
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{background:"#EEF5E0",color:"#4A6B00"}}>
                ✓ {appliedCount} site{appliedCount!==1?"s":""} updated{errorCount>0?` · ${errorCount} error${errorCount!==1?"s":""}`:""}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-slate-50 text-xs text-slate-700 uppercase tracking-wider">
                <th className="px-4 py-2 text-left font-semibold">Site</th>
                <th className="px-4 py-2 text-center font-semibold">Weight</th>
                {CB_COST_CATEGORIES.map(cat=>(
                  <th key={cat} className="px-3 py-2 text-right font-semibold whitespace-nowrap">{cat}</th>
                ))}
                <th className="px-4 py-2 text-right font-semibold">Alloc. Fee</th>
                <th className="px-4 py-2 text-center font-semibold">Status</th>
              </tr></thead>
              <tbody>{SITES.map((site,i)=>{
                const mapped=!!siteMap[site];
                const st=applyStatus[site];
                const weight=result.weights[site]||0;
                return(
                  <tr key={site} className={`border-t border-slate-50 ${i%2===0?"bg-white":"bg-slate-50/40"} ${!mapped?"opacity-35":""}`}>
                    <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">{site}</td>
                    <td className="px-4 py-2.5 text-center text-xs font-mono font-semibold text-slate-700">{(weight*100).toFixed(1)}%</td>
                    {CB_COST_CATEGORIES.map(cat=>(
                      <td key={cat} className="px-3 py-2.5 text-right font-mono text-xs text-slate-700">
                        ${(result.alloc[site][cat]||0).toLocaleString()}
                      </td>
                    ))}
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-800">
                      ${(result.alloc[site].total||0).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-center text-xs">
                      {!mapped&&<span className="text-slate-400">Not mapped</span>}
                      {mapped&&!st&&<span className="text-slate-400">—</span>}
                      {st==="ok"&&<span className="font-semibold text-green-600">✓ Applied</span>}
                      {st==="error"&&<span className="font-semibold text-red-500">✗ Error</span>}
                      {st==="skipped"&&<span className="text-slate-400">Skipped</span>}
                    </td>
                  </tr>
                );
              })}</tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50">
                  <td className="px-4 py-2.5 font-bold text-slate-800" colSpan={2}>District Total</td>
                  {CB_COST_CATEGORIES.map(cat=>(
                    <td key={cat} className="px-3 py-2.5 text-right font-mono font-semibold text-xs text-slate-700">
                      ${Math.round(parseFloat(catTotals[cat])||0).toLocaleString()}
                    </td>
                  ))}
                  <td className="px-4 py-2.5 text-right font-mono font-bold font-semibold">
                    ${Math.round(result.grandTotal).toLocaleString()}
                  </td>
                  <td/>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="p-5 border-t border-slate-100 space-y-3">
            <div className="text-xs text-slate-700">
              Writes the <strong className="text-slate-700">Clubhouse Allocation Fee ({which==="budgeted"?"Budgeted":"Actual"})</strong> field on each mapped program record.
              {SITES.filter(s=>!siteMap[s]).length>0&&` ${SITES.filter(s=>!siteMap[s]).length} unmapped site${SITES.filter(s=>!siteMap[s]).length!==1?"s":""} will be skipped.`}
            </div>
            {unmappedWithBasis.length>0&&(
              <div className="rounded border border-red-200 bg-red-50 p-4 text-xs text-red-700">
                <div className="font-bold mb-1">⚠ Cannot apply yet</div>
                {unmappedWithBasis.join(", ")} {unmappedWithBasis.length===1?"has":"have"} a number entered but no program record selected in Step 3.  That share (${unmappedWithBasis.reduce((sum,s)=>sum+(result.alloc[s]?.total||0),0).toLocaleString()}) would not be saved anywhere.  Pick the program record, or clear the number, then Calculate again.
              </div>
            )}
            {showOverwriteWarning&&(
              <div className="rounded border border-amber-200 bg-amber-50 p-4 space-y-3">
                <div className="text-sm font-bold text-amber-800">⚠ These sites already have a saved allocation</div>
                <div className="text-xs text-amber-700">
                  {sitesWithExistingFee.map(s=>{
                    const prog=programs.find(p=>p.id===siteMap[s]);
                    return <div key={s}>{s}: currently ${Math.round(prog?.[feeField]||0).toLocaleString()}</div>;
                  })}
                </div>
                <div className="text-xs text-amber-700">Applying will replace these values with the new calculation.  This cannot be undone.</div>
                <div className="flex gap-3">
                  <button onClick={()=>applyAll(true)}
                    className="px-4 py-2 text-xs font-bold rounded text-white transition"
                    style={{background:"#E35205"}}>
                    Yes, overwrite and apply
                  </button>
                  <button onClick={()=>setShowOverwriteWarning(false)}
                    className="px-4 py-2 text-xs font-semibold rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition">
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {!showOverwriteWarning&&(
              <button onClick={()=>applyAll(false)} disabled={applying||mappedCount===0||unmappedWithBasis.length>0}
                className="px-6 py-2.5 text-sm font-bold rounded text-white disabled:opacity-40 transition"
                style={{background:"#84BD00"}}>
                {applying?"Applying…":`✓ Apply to ${mappedCount} Site Program${mappedCount!==1?"s":""}`}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
