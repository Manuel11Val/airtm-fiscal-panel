// Motor FIFO & Fiscal (España AEAT + Perú SUNAT) — 100% en el navegador
// Sincronizado con tarifas fijas de Airtm Pro Analytics

const MINIMO_PERSONAL_ANUAL = 5550.0;
const UMBRAL_MODELO_721_EUR = 50000.0;

const FIXED_FEE_DEFAULTS = {
  "Bizum|Retirar": 2.00,
  "Bizum|Agregar": 1.50,
  "Banco de España|Retirar": 0.70,
  "Banco de España|Agregar": 0.80,
  "SEPA|Retirar": 0.40,
  "SEPA|Agregar": 0.20,
  "Bancos Perú|Retirar": 0.25,
  "Bancos Perú|Agregar": 0.10,
  "Yape|Retirar": 1.25,
  "Yape|Agregar": 0.40,
  "Wise|Retirar": 0.80,
  "Wise|Agregar": 1.00,
  "Banco Portugal|Retirar": 0.00,
  "Banco Portugal|Agregar": 0.00,
};

function parseNum(val) {
  if (val === null || val === undefined) return 0.0;
  const s = String(val).replace(/,/g, "").trim();
  if (!s || s === "-" || s === "nan" || s === "None") return 0.0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0.0;
}

function canonicalizeMethod(methodName) {
  const raw = String(methodName || "").trim();
  const norm = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (norm.includes("yape")) return "Yape";
  if (norm.includes("wise")) return "Wise";
  if (norm.includes("paypal")) return "PayPal";
  if (norm.includes("banco portugal") || norm.includes("banco de portugal") || (norm.includes("portugal") && norm.includes("banco"))) return "Banco Portugal";
  if (
    norm.includes("banco peru") || norm.includes("bancos peru") || norm.includes("bcp") ||
    norm.includes("interbank") || norm.includes("scotiabank") || norm.includes("plin") ||
    norm.includes("banbif") || /\bperu\b/.test(norm) || norm.includes("soles")
  ) return "Bancos Perú";
  if (norm.includes("banco de espana") || norm.includes("banco espana")) return "Banco de España";
  return raw;
}

// Parser CSV RFC-4180 ligero (soporta comillas, comas internas y BOM UTF-8)
function parseCSV(text) {
  const clean = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i++; }
        else { inQuotes = false; }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ",") { row.push(field); field = ""; }
      else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (ch !== "\r") field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  if (rows.length < 2) return [];

  const headers = rows[0].map(h => h.trim());
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].length === 1 && rows[i][0].trim() === "") continue;
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = rows[i][j] !== undefined ? rows[i][j] : "";
    }
    out.push(obj);
  }
  return out;
}

function cuotaEscalaAhorroES(base) {
  if (base <= 0) return 0;
  const tramos = [
    [6000, 0.19],
    [44000, 0.21],
    [150000, 0.23],
    [100000, 0.27],
    [Infinity, 0.30],
  ];
  let cuota = 0, rem = base;
  for (const [lim, rate] of tramos) {
    const parte = Math.min(rem, lim);
    cuota += parte * rate;
    rem -= parte;
    if (rem <= 0) break;
  }
  return Math.round(cuota * 100) / 100;
}

function simularIrpfES({
  gananciaFifoEur,
  rendimientosInvEur,
  recompensasEur,
  otrosIngresosGeneral = 0,
  gastosExtraDeducibles = 0,
  ajusteBcePct = 0,
  minimoPersonal = MINIMO_PERSONAL_ANUAL,
}) {
  const gananciaAdj = Math.max(0, gananciaFifoEur * (1 + ajusteBcePct / 100) - gastosExtraDeducibles);
  const baseAhorro = Math.round((gananciaAdj + rendimientosInvEur) * 100) / 100;
  const baseGeneral = Math.round((otrosIngresosGeneral + recompensasEur) * 100) / 100;

  const minRemAhorro = Math.max(0, minimoPersonal - baseGeneral);
  const minAplicadoAhorro = Math.min(baseAhorro, minRemAhorro);

  const cuotaBruta = cuotaEscalaAhorroES(baseAhorro);
  const cuotaMin = cuotaEscalaAhorroES(minAplicadoAhorro);
  const cuotaEstimada = Math.round(Math.max(0, cuotaBruta - cuotaMin) * 100) / 100;

  return {
    gananciaAdj: Math.round(gananciaAdj * 100) / 100,
    baseAhorro,
    baseGeneral,
    minAplicadoAhorro: Math.round(minAplicadoAhorro * 100) / 100,
    baseGravableAhorro: Math.round(Math.max(0, baseAhorro - minAplicadoAhorro) * 100) / 100,
    cuotaBrutaSinMinimo: cuotaBruta,
    cuotaEstimada,
  };
}

function calcularAuditoriaFiscal(rawRows, targetYear = 2026, fixedFees = FIXED_FEE_DEFAULTS) {
  // Filtrar completadas y mantener orden cronológico exacto (CSV de Airtm viene más reciente primero)
  const comp = rawRows
    .filter(r => String(r["Status"] || "").trim() === "Completada")
    .slice();
  if (comp.length >= 2 && String(comp[0]["Created At (UTC)"] || "") > String(comp[comp.length - 1]["Created At (UTC)"] || "")) {
    comp.reverse();
  }

  let lastEurPerUsd = 0.92;
  let lastPenPerUsd = 3.65;
  const enriched = comp.map(r => {
    const sc = String(r["Funds To Send Currency"] || "").trim();
    const rc = String(r["Funds To Receive Currency"] || "").trim();
    const er = parseNum(r["Exchange Rate"]);
    if ((sc === "EUR" || rc === "EUR") && er > 0.5 && er < 1.5) lastEurPerUsd = er;
    if ((sc === "PEN" || rc === "PEN") && er > 2.0 && er < 5.0) lastPenPerUsd = er;
    return { ...r, _eurPerUsd: lastEurPerUsd, _penPerUsd: lastPenPerUsd };
  });

  function toEur(amount, currency, r) {
    if (currency === "EUR" || currency === "EURC") return amount;
    if (currency === "USD" || currency === "USDC") return amount * r._eurPerUsd;
    if (currency === "PEN") return (amount / r._penPerUsd) * r._eurPerUsd;
    return 0;
  }

  const fifo = { USDC: [], EURC: [] };
  function fifoAdd(asset, qty, totalEurCost) {
    if (qty > 0 && fifo[asset]) fifo[asset].push([qty, totalEurCost / qty]);
  }
  function fifoSell(asset, qty, totalEurProceeds) {
    if (qty <= 0 || !fifo[asset]) return [0, 0];
    let rem = qty, costBasis = 0;
    while (rem > 1e-9 && fifo[asset].length > 0) {
      const lot = fifo[asset][0];
      if (lot[0] <= rem + 1e-9) {
        costBasis += lot[0] * lot[1];
        rem -= lot[0];
        fifo[asset].shift();
      } else {
        costBasis += rem * lot[1];
        lot[0] -= rem;
        rem = 0;
      }
    }
    return [costBasis, totalEurProceeds - costBasis];
  }

  let invPrincipal = 0;
  const detailRows = [];
  const byAsset = {};
  const monthly = {};
  const methodsEur = {};
  const methodsPen = {};
  const yearsSet = new Set();

  const totals = {
    totalOpsCompletadas: 0,
    opsVentaPermuta: 0,
    ventaEur: 0,
    compraEur: 0,
    gananciaFifoEur: 0,
    invGainUsdc: 0,
    invGainEur: 0,
    rewardsUsdc: 0,
    rewardsEur: 0,
    peerCommUsdc: 0,
    fixedFeeUsdc: 0,
    eurIn: 0,
    eurOut: 0,
    penIn: 0,
    penOut: 0,
  };

  let lastDate = "";
  let lastMainBalance = 0;

  for (const r of enriched) {
    const dtStr = String(r["Created At (UTC)"] || "").trim();
    const yr = /^\d{4}/.test(dtStr) ? Number(dtStr.slice(0, 4)) : null;
    if (yr) yearsSet.add(yr);
    const mo = dtStr.length >= 7 ? dtStr.slice(0, 7) : "Unknown";
    const inScope = targetYear === null || yr === targetYear;

    const t = String(r["Type"] || "").trim();
    const sc = String(r["Funds To Send Currency"] || "").trim();
    const rc = String(r["Funds To Receive Currency"] || "").trim();
    const sa = parseNum(r["Funds To Send Amount"]);
    const ra = parseNum(r["Funds To Receive Amount"]);
    const pm = String(r["Payment Method"] || "").trim() || "-";
    const isAcc = String(r["Is Acceptor"] || "").trim().toUpperCase() === "TRUE";
    const peerComm = parseNum(r["Peer Commission"]);

    const canonPm = canonicalizeMethod(pm);
    const fixedFee = (isAcc && (t === "Agregar" || t === "Retirar"))
      ? (fixedFees[`${canonPm}|${t}`] || 0)
      : 0;

    if (inScope) {
      if (!monthly[mo]) {
        monthly[mo] = {
          mes: mo, ops: 0, ventaEur: 0, compraEur: 0, gananciaEur: 0,
          eurIn: 0, eurOut: 0, penIn: 0, penOut: 0, peerCommUsdc: 0, fixedFeeUsdc: 0,
        };
      }
      totals.totalOpsCompletadas++;
      totals.peerCommUsdc += peerComm;
      totals.fixedFeeUsdc += fixedFee;
      monthly[mo].peerCommUsdc += peerComm;
      monthly[mo].fixedFeeUsdc += fixedFee;
      lastDate = dtStr;
      const mb = parseNum(r["Main Balance"]);
      if (mb > 0) lastMainBalance = mb;

      if (rc === "EUR") {
        totals.eurIn += ra; monthly[mo].eurIn += ra;
        if (!methodsEur[pm]) methodsEur[pm] = { name: pm, inOps: 0, inAmt: 0, outOps: 0, outAmt: 0 };
        methodsEur[pm].inOps++; methodsEur[pm].inAmt += ra;
      }
      if (sc === "EUR") {
        totals.eurOut += sa; monthly[mo].eurOut += sa;
        if (!methodsEur[pm]) methodsEur[pm] = { name: pm, inOps: 0, inAmt: 0, outOps: 0, outAmt: 0 };
        methodsEur[pm].outOps++; methodsEur[pm].outAmt += sa;
      }
      if (rc === "PEN") {
        totals.penIn += ra; monthly[mo].penIn += ra;
        if (!methodsPen[pm]) methodsPen[pm] = { name: pm, inOps: 0, inAmt: 0, outOps: 0, outAmt: 0 };
        methodsPen[pm].inOps++; methodsPen[pm].inAmt += ra;
      }
      if (sc === "PEN") {
        totals.penOut += sa; monthly[mo].penOut += sa;
        if (!methodsPen[pm]) methodsPen[pm] = { name: pm, inOps: 0, inAmt: 0, outOps: 0, outAmt: 0 };
        methodsPen[pm].outOps++; methodsPen[pm].outAmt += sa;
      }
    }

    const recordSale = (asset, tipoLabel, metodoLabel, enviadoStr, recibidoStr, proceedsEur, cost, gain) => {
      if (!inScope) return;
      totals.opsVentaPermuta++;
      totals.ventaEur += proceedsEur;
      totals.compraEur += cost;
      totals.gananciaFifoEur += gain;
      if (!byAsset[asset]) byAsset[asset] = { asset, ops: 0, ventaEur: 0, compraEur: 0, gananciaEur: 0 };
      byAsset[asset].ops++; byAsset[asset].ventaEur += proceedsEur; byAsset[asset].compraEur += cost; byAsset[asset].gananciaEur += gain;
      monthly[mo].ops++; monthly[mo].ventaEur += proceedsEur; monthly[mo].compraEur += cost; monthly[mo].gananciaEur += gain;
      detailRows.push({
        Fecha_UTC: dtStr,
        Transaction_ID: r["Transaction ID"] || "",
        Activo: asset,
        Tipo: tipoLabel,
        Metodo_Pago: metodoLabel,
        Enviado: enviadoStr,
        Recibido: recibidoStr,
        Valor_Transmision_EUR: proceedsEur.toFixed(2),
        Coste_Adquisicion_FIFO_EUR: cost.toFixed(2),
        Ganancia_Perdida_EUR: gain.toFixed(2),
      });
    };

    if (t === "Inversion") { invPrincipal += sa; continue; }
    if (t === "Retiro" && pm === "Cuenta de Inversiones") {
      if (ra > invPrincipal) {
        const y = ra - invPrincipal;
        invPrincipal = 0;
        const ye = toEur(y, "USDC", r);
        fifoAdd("USDC", y, ye);
        if (inScope) { totals.invGainUsdc += y; totals.invGainEur += ye; }
      } else {
        invPrincipal -= ra;
      }
      continue;
    }
    if (t.includes("Recompensa") || t.includes("Promoción")) {
      const ve = toEur(ra, rc, r);
      fifoAdd(rc, ra, ve);
      if (inScope) { totals.rewardsUsdc += ra; totals.rewardsEur += ve; }
      continue;
    }
    if (t === "Fondos recibidos") {
      fifoAdd(rc, ra, toEur(ra, rc, r));
      continue;
    }
    if (t === "Fondos enviados") {
      const ve = toEur(sa, sc, r);
      const [cost, gain] = fifoSell(sc, sa, ve);
      recordSale(sc, t, pm, `${sa.toFixed(2)} ${sc}`, "Envío P2P", ve, cost, gain);
      continue;
    }
    if (t === "Conversión") {
      const ve = toEur(ra, rc, r);
      const [cost, gain] = fifoSell(sc, sa, ve);
      fifoAdd(rc, ra, ve);
      recordSale(sc, "Permuta", `${sc} -> ${rc}`, `${sa.toFixed(2)} ${sc}`, `${ra.toFixed(2)} ${rc}`, ve, cost, gain);
      continue;
    }
    if ((rc === "USDC" || rc === "EURC") && (sc === "EUR" || sc === "PEN" || sc === "USD")) {
      fifoAdd(rc, ra, toEur(sa, sc, r));
      continue;
    }
    if ((sc === "USDC" || sc === "EURC") && (rc === "EUR" || rc === "PEN" || rc === "USD")) {
      const pe = toEur(ra, rc, r);
      const [cost, gain] = fifoSell(sc, sa, pe);
      recordSale(sc, t, pm, `${sa.toFixed(2)} ${sc}`, `${ra.toFixed(2)} ${rc}`, pe, cost, gain);
      continue;
    }
  }

  const remUsdc = fifo.USDC.reduce((acc, x) => acc + x[0], 0);
  const remCostEur = fifo.USDC.reduce((acc, x) => acc + x[0] * x[1], 0);

  return {
    totals,
    monthly: Object.values(monthly).sort((a, b) => a.mes.localeCompare(b.mes)),
    detailRows,
    byAsset: Object.values(byAsset).sort((a, b) => a.asset.localeCompare(b.asset)),
    methodsEur: Object.values(methodsEur).sort((a, b) => (b.inAmt + b.outAmt) - (a.inAmt + a.outAmt)),
    methodsPen: Object.values(methodsPen).sort((a, b) => (b.inAmt + b.outAmt) - (a.inAmt + a.outAmt)),
    saldoFifoUsdc: Math.round(remUsdc * 100) / 100,
    saldoFifoCosteEur: Math.round(remCostEur * 100) / 100,
    lastDate,
    lastMainBalance: Math.round(lastMainBalance * 100) / 100,
    availableYears: Array.from(yearsSet).sort((a, b) => b - a),
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    FIXED_FEE_DEFAULTS,
    parseCSV,
    calcularAuditoriaFiscal,
    simularIrpfES,
  };
}
