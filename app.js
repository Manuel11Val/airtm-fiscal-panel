// Interfaz interactiva del Panel Fiscal Airtm (HTML + Tailwind, sin Streamlit)

const STORAGE_FEES_KEY = "airtm_fiscal_fixed_fees_v1";
const STORAGE_CHECKS_KEY = "airtm_fiscal_checks_v1";
const STORAGE_DRIVE_KEY = "airtm_fiscal_drive_url_v1";

const CHECKLIST = [
  { id: "c1", title: "Exportar CSV definitivo de Airtm hasta el 31/12", desc: "Al cerrar diciembre, descarga el historial completo del año y arrástralo aquí." },
  { id: "c2", title: "Descargar extractos bancarios anuales de España", desc: "Bizum, Banco de España, Wise y Revolut para cuadrar entradas y salidas en EUR." },
  { id: "c3", title: "Guardar constancias de transferencias de tus padres (Perú)", desc: "Acredita el origen familiar para manutención/estudios (art. 142 Código Civil y respaldo SUNAT)." },
  { id: "c4", title: "Anotar registro simple de cambios puntuales a amigos", desc: "Nombre, fecha y monto aproximado de los cambios en soles para justificar entradas en PEN." },
  { id: "c5", title: "Confirmar saldo cripto en el extranjero al 31/12", desc: "Si la suma en Airtm + otros exchanges es < 50.000 €, quedas exento del Modelo 721." },
  { id: "c6", title: "Presentar Modelo 100 en Renta WEB (abril – junio)", desc: "Copiar y pegar las Casillas 1800–1814, 0027 y 0304 de la pestaña 2." }
];

let rawRows = [];
let currentAudit = null;
let selectedYear = 2026;
let fixedFees = loadFixedFees();

function loadFixedFees() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_FEES_KEY) || "null");
    if (saved && typeof saved === "object") return { ...FIXED_FEE_DEFAULTS, ...saved };
  } catch (e) {}
  return { ...FIXED_FEE_DEFAULTS };
}

function saveFixedFees() {
  try { localStorage.setItem(STORAGE_FEES_KEY, JSON.stringify(fixedFees)); } catch (e) {}
}

const fmtEur = (n) => Number(n || 0).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const fmtPen = (n) => Number(n || 0).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " S/";
const fmtNum = (n) => Number(n || 0).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function setStatus(msg, tone = "info") {
  const el = document.getElementById("load-status");
  const colors = {
    ok: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
    warn: "text-amber-300 border-amber-500/30 bg-amber-500/10",
    err: "text-rose-400 border-rose-500/30 bg-rose-500/10",
    info: "text-sky-300 border-sky-500/30 bg-sky-500/10",
  };
  el.className = `text-xs px-3 py-2 rounded-lg border ${colors[tone] || colors.info}`;
  el.textContent = msg;
}

function loadCsvText(text, sourceLabel) {
  const parsed = parseCSV(text);
  if (!parsed.length || !("Created At (UTC)" in parsed[0])) {
    setStatus("El archivo no parece un CSV válido de Airtm (falta la columna 'Created At (UTC)').", "err");
    return;
  }
  rawRows = parsed;
  const preview = calcularAuditoriaFiscal(rawRows, null, fixedFees);
  const yearSel = document.getElementById("year-select");
  const years = preview.availableYears.length ? preview.availableYears : [2026];
  yearSel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join("") + `<option value="ALL">Todos</option>`;
  selectedYear = years[0];
  yearSel.value = String(selectedYear);

  document.getElementById("empty-state").classList.add("hidden");
  document.getElementById("dashboard-content").classList.remove("hidden");
  setStatus(`Cargado correctamente desde ${sourceLabel} (${rawRows.length.toLocaleString("es-ES")} filas).`, "ok");
  recomputeAndRender();
}

function recomputeAndRender() {
  if (!rawRows.length) return;
  const yr = selectedYear === "ALL" ? null : Number(selectedYear);
  currentAudit = calcularAuditoriaFiscal(rawRows, yr, fixedFees);
  const t = currentAudit.totals;

  // Header badges
  document.getElementById("badge-saldo").textContent = `Saldo FIFO: ${fmtNum(currentAudit.saldoFifoUsdc)} USDC`;
  const m721 = currentAudit.saldoFifoCosteEur < UMBRAL_MODELO_721_EUR ? "Modelo 721: Exento" : "Modelo 721: Revisar (>50k€)";
  document.getElementById("badge-721").textContent = m721;
  document.getElementById("header-sub").textContent =
    `${t.totalOpsCompletadas.toLocaleString("es-ES")} operaciones completadas • Última tx: ${currentAudit.lastDate || "-"}`;

  // KPIs
  document.getElementById("kpi-ganancia").textContent = fmtEur(t.gananciaFifoEur);
  document.getElementById("kpi-ops").textContent = `${t.opsVentaPermuta} ventas/permutas • +${fmtEur(t.invGainEur + t.rewardsEur)} inv/rec`;
  document.getElementById("kpi-eur-in").textContent = fmtEur(t.eurIn);
  document.getElementById("kpi-eur-sub").textContent = `Salidas: ${fmtEur(t.eurOut)} • Neto: ${fmtEur(t.eurIn - t.eurOut)}`;
  document.getElementById("kpi-pen-out").textContent = fmtPen(t.penOut);
  document.getElementById("kpi-pen-sub").textContent = `Entradas: ${fmtPen(t.penIn)} • Neto: ${fmtPen(t.penIn - t.penOut)}`;

  updateSimulator();
  renderMonthlyChart();
  renderRentaWeb();
  renderFlujos();
  renderTarifasFijas();
}

function updateSimulator() {
  if (!currentAudit) return;
  const t = currentAudit.totals;
  const otros = Number(document.getElementById("sim-otros").value);
  const gastos = Number(document.getElementById("sim-gastos").value);
  const bce = Number(document.getElementById("sim-bce").value);

  document.getElementById("val-otros").textContent = otros.toLocaleString("es-ES") + " €";
  document.getElementById("val-gastos").textContent = gastos.toLocaleString("es-ES") + " €";
  document.getElementById("val-bce").textContent = (bce >= 0 ? "+" : "") + bce.toFixed(1) + "%";

  const sim = simularIrpfES({
    gananciaFifoEur: t.gananciaFifoEur,
    rendimientosInvEur: t.invGainEur,
    recompensasEur: t.rewardsEur,
    otrosIngresosGeneral: otros,
    gastosExtraDeducibles: gastos,
    ajusteBcePct: bce,
  });

  document.getElementById("kpi-cuota").textContent = fmtEur(sim.cuotaEstimada);
  document.getElementById("out-base-ahorro").textContent = fmtEur(sim.baseAhorro);
  document.getElementById("out-minimo").textContent = "-" + fmtEur(sim.minAplicadoAhorro);
  document.getElementById("out-gravable").textContent = fmtEur(sim.baseGravableAhorro);
  document.getElementById("out-cuota").textContent = fmtEur(sim.cuotaEstimada);
  document.getElementById("comp-a").textContent = "~" + fmtEur(sim.cuotaEstimada);
  document.getElementById("comp-b").textContent = "~" + fmtEur(sim.cuotaBrutaSinMinimo);
}

function renderMonthlyChart() {
  const data = currentAudit.monthly;
  const el = document.getElementById("monthly-chart");
  if (!data.length) { el.innerHTML = "<p class='text-xs text-slate-400'>Sin datos en este período.</p>"; return; }

  const maxG = Math.max(...data.map(d => Math.abs(d.gananciaEur)), 1);
  const w = 720, h = 210, padL = 52, padR = 16, padT = 18, padB = 34;
  const cw = w - padL - padR, ch = h - padT - padB;
  const step = cw / data.length;
  const barW = Math.min(44, step * 0.62);

  let svg = `<svg viewBox="0 0 ${w} ${h}" class="w-full min-w-[520px] h-auto select-none">`;
  [0, 0.25, 0.5, 0.75, 1].forEach(f => {
    const y = padT + ch * (1 - f);
    svg += `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#1e293b" stroke-dasharray="3,3" />`;
    svg += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#94a3b8">${Math.round(maxG * f)}€</text>`;
  });

  data.forEach((d, i) => {
    const x = padL + i * step + (step - barW) / 2;
    const bh = Math.max(2, (Math.max(0, d.gananciaEur) / maxG) * ch);
    const y = padT + ch - bh;
    const label = d.mes.slice(5);
    svg += `
      <g class="cursor-pointer month-bar" data-idx="${i}">
        <rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="4" fill="#38bdf8" opacity="0.9" />
        <text x="${x + barW / 2}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#94a3b8">${label}</text>
      </g>`;
  });
  svg += `</svg>`;
  el.innerHTML = svg;

  document.getElementById("month-badge").textContent =
    `Total: ${fmtEur(currentAudit.totals.gananciaFifoEur)} (${currentAudit.totals.opsVentaPermuta} ops)`;

  document.querySelectorAll(".month-bar").forEach(g => {
    const show = () => {
      const d = data[Number(g.dataset.idx)];
      document.getElementById("month-badge").textContent =
        `${d.mes}: Ganancia ${fmtEur(d.gananciaEur)} | Venta ${fmtEur(d.ventaEur)} | Compra ${fmtEur(d.compraEur)} (${d.ops} ops)`;
    };
    g.addEventListener("mouseenter", show);
    g.addEventListener("click", show);
  });
}

function renderRentaWeb() {
  const t = currentAudit.totals;
  document.getElementById("renta-assets-body").innerHTML = currentAudit.byAsset.map(a => `
    <tr>
      <td class="py-2 pr-3 font-semibold text-sky-300">${a.asset}</td>
      <td class="py-2 px-3 text-right">${a.ops}</td>
      <td class="py-2 px-3 text-right">${fmtEur(a.ventaEur)}</td>
      <td class="py-2 px-3 text-right text-slate-400">${fmtEur(a.compraEur)}</td>
      <td class="py-2 pl-3 text-right font-semibold text-emerald-400">${fmtEur(a.gananciaEur)}</td>
    </tr>`).join("");

  document.getElementById("box-0027").textContent =
    `Importe bruto: ${fmtEur(t.invGainEur)} (${fmtNum(t.invGainUsdc)} USDC) | Retención: 0,00 €`;
  document.getElementById("box-0304").textContent =
    `Importe: ${fmtEur(t.rewardsEur)} (${fmtNum(t.rewardsUsdc)} USDC)`;
}

function renderFlujos() {
  document.getElementById("table-eur").innerHTML = currentAudit.methodsEur.map(m => `
    <tr>
      <td class="py-2 pr-2 font-sans text-slate-200">${m.name}</td>
      <td class="py-2 px-2 text-right text-emerald-400">${fmtNum(m.inAmt)}</td>
      <td class="py-2 px-2 text-right text-slate-400">${fmtNum(m.outAmt)}</td>
      <td class="py-2 pl-2 text-right">${m.inOps + m.outOps}</td>
    </tr>`).join("");

  document.getElementById("table-pen").innerHTML = currentAudit.methodsPen.map(m => `
    <tr>
      <td class="py-2 pr-2 font-sans text-slate-200">${m.name}</td>
      <td class="py-2 px-2 text-right text-amber-300">${fmtNum(m.outAmt)}</td>
      <td class="py-2 px-2 text-right text-slate-400">${fmtNum(m.inAmt)}</td>
      <td class="py-2 pl-2 text-right">${m.inOps + m.outOps}</td>
    </tr>`).join("");

  document.getElementById("table-monthly").innerHTML = currentAudit.monthly.map(d => `
    <tr>
      <td class="py-2 pr-2 font-semibold">${d.mes}</td>
      <td class="py-2 px-2 text-right">${d.ops}</td>
      <td class="py-2 px-2 text-right">${fmtNum(d.ventaEur)}</td>
      <td class="py-2 px-2 text-right text-slate-400">${fmtNum(d.compraEur)}</td>
      <td class="py-2 px-2 text-right font-semibold text-emerald-400">+${fmtNum(d.gananciaEur)}</td>
      <td class="py-2 px-2 text-right">${fmtNum(d.eurIn)}</td>
      <td class="py-2 px-2 text-right text-slate-400">${fmtNum(d.eurOut)}</td>
      <td class="py-2 pl-2 text-right text-amber-300">${fmtNum(d.penOut)}</td>
    </tr>`).join("");
}

function renderTarifasFijas() {
  const t = currentAudit.totals;
  document.getElementById("fee-var").textContent = `${fmtNum(t.peerCommUsdc)} USDC`;
  document.getElementById("fee-fix").textContent = `${fmtNum(t.fixedFeeUsdc)} USDC`;
  document.getElementById("fee-tot").textContent = `${fmtNum(t.peerCommUsdc + t.fixedFeeUsdc)} USDC`;

  const tbody = document.getElementById("fees-editor-body");
  tbody.innerHTML = Object.entries(fixedFees).map(([key, val]) => {
    const [method, op] = key.split("|");
    return `
      <tr>
        <td class="py-2 pr-3 font-sans">${method}</td>
        <td class="py-2 px-3">${op}</td>
        <td class="py-2 pl-3 text-right">
          <input type="number" step="0.05" min="0" data-key="${key}" value="${val.toFixed(2)}"
            class="fee-input w-24 text-right bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-100" />
        </td>
      </tr>`;
  }).join("");

  document.querySelectorAll(".fee-input").forEach(inp => {
    inp.addEventListener("change", () => {
      fixedFees[inp.dataset.key] = Math.max(0, parseFloat(inp.value) || 0);
      saveFixedFees();
      recomputeAndRender();
    });
  });
}

function downloadCsv(filename, rows) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.join(","),
    ...rows.map(r => headers.map(h => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(",")),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Cargar desde Apps Script de Drive (igual que AirTM Pro), Google Sheets CSV o URL directa
async function loadFromUrl(url) {
  const cleanUrl = (url || "").trim();
  if (!cleanUrl) return;
  try { localStorage.setItem(STORAGE_DRIVE_KEY, cleanUrl); } catch (e) {}

  let fetchUrl = cleanUrl;
  const isAppsScript = cleanUrl.includes("script.google.com/macros/s/");
  const sheetMatch = cleanUrl.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (sheetMatch && !cleanUrl.includes("output=csv") && !cleanUrl.includes("format=csv")) {
    fetchUrl = `https://docs.google.com/spreadsheets/d/${sheetMatch[1]}/export?format=csv`;
  }
  const fileMatch = cleanUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch) {
    fetchUrl = `https://drive.google.com/uc?export=download&id=${fileMatch[1]}`;
  }

  setStatus("Sincronizando CSV desde enlace...", "info");
  const tryRead = async (u) => {
    const resp = await fetch(u, { redirect: "follow", cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = await resp.text();
    if (text.trim().startsWith("{")) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed.data === "string") return parsed.data;
      if (parsed && parsed.error) throw new Error(parsed.error);
    }
    return text;
  };

  try {
    const csvText = await tryRead(fetchUrl);
    loadCsvText(csvText, isAppsScript ? "Google Drive (Apps Script)" : "enlace externo");
  } catch (err) {
    if (isAppsScript) {
      try {
        const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(fetchUrl)}`;
        const csvText = await tryRead(proxyUrl);
        loadCsvText(csvText, "Google Drive (respaldo)");
        return;
      } catch (_) {}
    }
    setStatus(
      "No se pudo descargar desde ese enlace (bloqueo CORS o URL no válida). Usa tu enlace de Apps Script, Google Sheets publicado como CSV, o arrastra el archivo CSV directamente.",
      "warn"
    );
  }
}

// Checklist
function initChecklist() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORAGE_CHECKS_KEY) || "{}"); } catch (e) {}
  const render = () => {
    document.getElementById("checklist-items").innerHTML = CHECKLIST.map(c => `
      <label class="flex items-start gap-3 p-3 rounded-lg border border-slate-800 bg-slate-950/60 cursor-pointer hover:border-slate-700">
        <input type="checkbox" data-id="${c.id}" ${saved[c.id] ? "checked" : ""} class="mt-0.5 accent-sky-400" />
        <div class="text-xs">
          <div class="font-semibold ${saved[c.id] ? "line-through text-slate-500" : "text-slate-100"}">${c.title}</div>
          <div class="text-slate-400 mt-0.5">${c.desc}</div>
        </div>
      </label>`).join("");
    const done = CHECKLIST.filter(c => saved[c.id]).length;
    document.getElementById("check-progress").textContent = `${done} / ${CHECKLIST.length} completados`;
    document.querySelectorAll("#checklist-items input").forEach(cb => {
      cb.addEventListener("change", () => {
        saved[cb.dataset.id] = cb.checked;
        try { localStorage.setItem(STORAGE_CHECKS_KEY, JSON.stringify(saved)); } catch (e) {}
        render();
      });
    });
  };
  render();
}

// Init DOM events tras pasar Supabase Auth + Face ID
document.addEventListener("DOMContentLoaded", () => {
  const bootFiscalApp = () => {
    // Tabs
    const tabs = document.querySelectorAll(".tab-btn");
    const panels = document.querySelectorAll(".tab-panel");
    const setTab = (id) => {
      tabs.forEach(b => {
        const act = b.dataset.tab === id;
        b.classList.toggle("border-sky-400", act);
        b.classList.toggle("text-sky-400", act);
        b.classList.toggle("border-transparent", !act);
        b.classList.toggle("text-slate-400", !act);
      });
      panels.forEach(p => p.classList.toggle("hidden", p.id !== "tab-" + id));
    };
    tabs.forEach(b => b.addEventListener("click", () => setTab(b.dataset.tab)));
    setTab("resumen");

    // File input + drag/drop
    const fileInput = document.getElementById("csv-file-input");
    fileInput.addEventListener("change", (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (ev) => loadCsvText(ev.target.result, f.name);
      reader.readAsText(f, "utf-8");
    });

    const dropZone = document.getElementById("drop-zone");
    ["dragenter", "dragover"].forEach(ev => dropZone.addEventListener(ev, (e) => {
      e.preventDefault(); dropZone.classList.add("border-sky-400", "bg-sky-500/10");
    }));
    ["dragleave", "drop"].forEach(ev => dropZone.addEventListener(ev, (e) => {
      e.preventDefault(); dropZone.classList.remove("border-sky-400", "bg-sky-500/10");
    }));
    dropZone.addEventListener("drop", (e) => {
      const f = e.dataTransfer.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (ev) => loadCsvText(ev.target.result, f.name);
      reader.readAsText(f, "utf-8");
    });

    // Drive/Apps Script/Sheets URL loader (guardado solo en localStorage de tu navegador)
    const urlInput = document.getElementById("drive-url-input");
    const openDriveBtn = document.getElementById("btn-open-drive");
    const syncDriveHref = (val) => {
      const v = (val || "").trim();
      if (openDriveBtn) openDriveBtn.href = v.startsWith("http") ? v : "https://drive.google.com";
    };
    try {
      const savedUrl = localStorage.getItem(STORAGE_DRIVE_KEY);
      if (savedUrl) {
        urlInput.value = savedUrl;
        syncDriveHref(savedUrl);
        loadFromUrl(savedUrl);
      }
    } catch (e) {}
    urlInput.addEventListener("input", () => syncDriveHref(urlInput.value));
    document.getElementById("btn-load-url").addEventListener("click", () => {
      syncDriveHref(urlInput.value);
      loadFromUrl(urlInput.value);
    });

    // Year selector
    document.getElementById("year-select").addEventListener("change", (e) => {
      selectedYear = e.target.value;
      recomputeAndRender();
    });

    // Simulator sliders
    ["sim-otros", "sim-gastos", "sim-bce"].forEach(id => {
      document.getElementById(id).addEventListener("input", updateSimulator);
    });

    // Export CSVs
    document.getElementById("btn-dl-detail").addEventListener("click", () => {
      if (currentAudit) downloadCsv(`detalle_fifo_${selectedYear}.csv`, currentAudit.detailRows);
    });
    document.getElementById("btn-dl-monthly").addEventListener("click", () => {
      if (currentAudit) downloadCsv(`resumen_mensual_${selectedYear}.csv`, currentAudit.monthly);
    });

    // Reset fees
    document.getElementById("btn-reset-fees").addEventListener("click", () => {
      fixedFees = { ...FIXED_FEE_DEFAULTS };
      saveFixedFees();
      recomputeAndRender();
    });

    initChecklist();
  };

  if (typeof window.runAirtmAuthGate === "function") {
    window.runAirtmAuthGate("AirTM Fiscal Panel", bootFiscalApp);
  } else {
    document.documentElement.classList.remove("auth-gate-pending");
    bootFiscalApp();
  }
});
