/* Read-only analytics. No writes to store totals, visit history or spreadsheet data. */
(function (root) {
  "use strict";
  const num = v => Number.isFinite(Number(v)) ? Number(v) : 0;
  const positiveInt = v => Math.max(0, Math.floor(num(v)));
  const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
  const dateOf = l => String(l.date || "").slice(0, 10);
  const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d);
  // Original log order within a day is authoritative, including calendar edits.
  const chronological = (a, b) => dateOf(a).localeCompare(dateOf(b));
  const fmtDate = (l, i) => dateOf(l) + "|" + String(i).padStart(12, "0");
  const median = xs => {
    if (!xs.length) return null;
    const a = [...xs].sort((x, y) => x - y), i = Math.floor(a.length / 2);
    return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
  };

  const mean = xs => xs.length ? xs.reduce((sum, x) => sum + x, 0) / xs.length : null;

  // Suppress only unusually high visit profits in the assessment. Keep zero
  // and negative values, and keep every actual visit/log intact. The baseline
  // excludes the largest positive visit so a lone jackpot cannot set its own
  // cap. Repeated high-profit visits can raise the cap naturally.
  function profitAdjustment(profits) {
    const positive = profits.filter(p => p > 0).sort((a, b) => a - b);
    const baseline = median(positive.slice(0, -1));
    const cap = Math.max(30000, Math.round((baseline || 0) * 3));
    const adjusted = profits.map(p => Math.min(p, cap));
    return {
      adjusted,
      cap,
      baseline,
      adjustedCount: profits.filter(p => p > cap).length,
      average: mean(adjusted),
      positiveCount: positive.length
    };
  }

  // Frequency = distinct surviving category-entry events (not number of products).
  // A removal consumes the latest surviving quantities, without counting as a use.
  // For older aggregate-only records the number of registrations is unknown: one
  // fallback occurrence per store/category, never add totals on top of log counts.
  function categoryHistory(stores, logs, limit = 10) {
    const byStore = new Map(stores.map(s => [String(s.id), new Map()]));
    for (const [index, log] of [...logs].sort(chronological).entries()) {
      if (log.type !== "category") continue;
      const cats = byStore.get(String(log.storeId));
      const cat = String(log.category || "").trim(), qty = num(log.delta);
      if (!cats || !cat || !qty) continue;
      if (!cats.has(cat)) cats.set(cat, []);
      const entries = cats.get(cat);
      if (qty > 0) {
        entries.push({ qty, last: fmtDate(log, index) });
      } else {
        let remaining = -qty;
        while (remaining > 0 && entries.length) {
          const last = entries[entries.length - 1];
          const used = Math.min(last.qty, remaining);
          last.qty -= used;
          remaining -= used;
          if (last.qty <= 0) entries.pop();
        }
      }
    }
    const freq = new Map();
    for (const store of stores) {
      const cats = byStore.get(String(store.id));
      if (!cats) continue;
      for (const [key, qty] of Object.entries(store.categoryCounts || {})) {
        const cat = key.trim();
        if (!cat || num(qty) <= 0) continue;
        const entries = cats.get(cat) || [];
        const data = freq.get(cat) || { count: 0, last: "" };
        data.count += entries.length || 1;
        // Fallback has no known category usage date.
        const last = entries.length ? entries[entries.length - 1].last : "";
        if (last > data.last) data.last = last;
        freq.set(cat, data);
      }
      // Logs also support older backups missing the categoryCounts field.
      if (!Object.keys(store.categoryCounts || {}).length) {
        for (const [cat, entries] of cats) {
          if (!entries.length) continue;
          const data = freq.get(cat) || { count: 0, last: "" };
          data.count += entries.length;
          const last = entries[entries.length - 1].last;
          if (last > data.last) data.last = last;
          freq.set(cat, data);
        }
      }
    }
    return [...freq.entries()].sort(([a, x], [b, y]) =>
      y.count - x.count || y.last.localeCompare(x.last) || a.localeCompare(b, "ja")
    ).slice(0, limit).map(([cat]) => cat);
  }

  // Older logs were stored by date, not by individual visit. Do not turn the
  // sum of an ambiguous multi-visit day into a fake single-visit jackpot.
  function visitHistory(store, source, dwellRecords = []) {
    const logs = source.filter(l => String(l.storeId) === String(store.id))
      .filter(l => validDate(dateOf(l))).sort(chronological);
    const days = new Map(), ids = new Map(), events = [];
    let uncertainDays = 0, dailyPeak = 0, dailyPeakDate = "";
    const getDay = date => {
      if (!days.has(date)) days.set(date, { date, visits: [], unlinked: [], rawProfit: 0, crossDateTargets: new Set() });
      return days.get(date);
    };
    // Create visit slots, honoring effective negative/removed visit records.
    const explicit = [];
    for (const l of logs) {
      if (l.type !== "visit") continue;
      const day = getDay(dateOf(l));
      const n = Math.min(10000, positiveInt(Math.abs(num(l.delta))));
      if (num(l.delta) > 0) {
        for (let i = 0; i < n; i++) {
          const v = { date: day.date, timestamp: String(l.createdAt || ""), id: n === 1 ? String(l.visitId || "") : "", profit: 0, successes: 0, items: 0 };
          day.visits.push(v);
          explicit.push(v);
        }
      } else {
        for (let i = 0; i < n && explicit.length; i++) {
          const v = explicit.pop();
          const arr = getDay(v.date).visits;
          arr.splice(arr.indexOf(v), 1);
        }
      }
    }
    // Recover IDs for pre-update visit logs only when a unique dwell record
    // matches the original entry timestamp. Never pair by shop name or order alone.
    const dwell = dwellRecords.filter(d => d && String(d.storeId) === String(store.id) && d.id);
    const knownIds = new Set(explicit.map(v => v.id).filter(Boolean));
    for (const v of explicit) {
      if (v.id || !Number.isFinite(Date.parse(v.timestamp))) continue;
      const candidates = dwell.filter(d => !knownIds.has(String(d.id)) &&
        Math.abs(Date.parse(d.enteredAt) - Date.parse(v.timestamp)) <= 10000);
      if (candidates.length !== 1) continue;
      const d = candidates[0];
      if (explicit.filter(other => Math.abs(Date.parse(d.enteredAt) - Date.parse(other.timestamp)) <= 10000).length !== 1) continue;
      v.id = String(d.id);
      knownIds.add(v.id);
    }
    // A visit ID must identify exactly one surviving visit.
    for (const v of explicit) {
      if (!v.id) continue;
      ids.set(v.id, ids.has(v.id) ? null : v);
    }

    // Legacy detailed purchases already contain a visitId on their item log.
    // Recover the matching success/profit logs only within the recorded batch.
    const recovered = new Map();
    for (let i = 0; i < logs.length; i++) {
      const start = logs[i];
      if (start.type !== "success" || num(start.delta) !== 1 || start.visitId) continue;
      const time = Date.parse(start.createdAt);
      if (!Number.isFinite(time)) continue;
      const sameBatch = l => l && dateOf(l) === dateOf(start) &&
        Math.abs(Date.parse(l.createdAt) - time) <= 100;
      const itemLogs = [];
      let j = i + 1;
      while (logs[j]?.type === "items" && num(logs[j].delta) > 0 && sameBatch(logs[j])) itemLogs.push(logs[j++]);
      if (!itemLogs.length) continue;
      const linked = new Set(itemLogs.map(l => String(l.purchaseEstimate?.visitId || "")));
      if (linked.size !== 1 || !ids.get([...linked][0])) continue;
      const id = [...linked][0];
      while (logs[j]?.type === "category" && num(logs[j].delta) > 0 && sameBatch(logs[j])) j++;
      recovered.set(start, id);
      itemLogs.forEach(l => recovered.set(l, id));
      if (logs[j]?.type === "profit" && num(logs[j].delta) > 0 && sameBatch(logs[j])) recovered.set(logs[j], id);
    }

    const apply = (v, l) => {
      if (l.type === "success") v.successes += num(l.delta);
      else if (l.type === "items") v.items += num(l.delta);
      else v.profit += num(l.delta);
    };
    for (const l of logs) {
      if (!["success", "items", "profit", "profit_adjust"].includes(l.type)) continue;
      const day = getDay(dateOf(l));
      if (l.type === "profit" || l.type === "profit_adjust") {
        if (l.note === "店舗累計利益修正") continue; // not a purchase
        day.rawProfit += num(l.delta);
      }
      const id = String(l.visitId || recovered.get(l) || (l.type === "items" ? l.purchaseEstimate?.visitId : "") || "");
      const target = id ? ids.get(id) : null;
      if (target) {
        if (target.date !== day.date) day.crossDateTargets.add(target);
        apply(target, l);
      } else {
        day.unlinked.push(l);
      }
    }
    const withheld = new Set();
    let impliedBudget = Math.max(0, positiveInt(store.visits) - explicit.length);
    for (const day of [...days.values()].sort((a, b) => a.date.localeCompare(b.date))) {
      const unlinked = day.unlinked;
      const totals = { profit: 0, successes: 0, items: 0 };
      unlinked.forEach(l => apply(totals, l));
      const activity = unlinked.some(l => num(l.delta) !== 0);
      
      // Legacy days with a single success but no explicit visit can only fill
      // a visit missing from the stored visit counter, never invent extra visits.
      if (!day.visits.length && impliedBudget && totals.successes === 1 &&
          !unlinked.some(l => l.visitId)) {
        day.visits.push({ date: day.date, timestamp: "", id: "", profit: 0, successes: 0, items: 0 });
        impliedBudget--;
      }
      const invalidLink = unlinked.some(l => l.visitId && !ids.get(String(l.visitId)));
      const hasUnlinkedProfit = unlinked.some(l => (l.type === "profit" || l.type === "profit_adjust") && num(l.delta));
      const crossDateAmbiguous = day.crossDateTargets.size > 0 && hasUnlinkedProfit;
      const onlyProfit = day.visits.length === 1 && totals.profit !== 0 &&
        totals.successes + day.visits[0].successes <= 0 && totals.items + day.visits[0].items <= 0 &&
        day.visits[0].profit === 0 && !unlinked.some(l => l.type === "profit" && l.note === "カレンダーから追加");
      if (crossDateAmbiguous || onlyProfit) {
        // A day-level correction to an off-day purchase or an old standalone
        // cumulative profit edit cannot safely identify the affected visit.
        for (const v of [...day.visits, ...day.crossDateTargets]) withheld.add(v);
      }
      if (day.visits.length === 1 && !invalidLink && !crossDateAmbiguous && !onlyProfit) {
        const v = day.visits[0];
        unlinked.forEach(l => apply(v, l));
      } else if ((day.visits.length !== 1 && activity) || invalidLink || crossDateAmbiguous || onlyProfit) {
        // Unassigned records on a multi-visit day or with no matching visit:
        // withhold all affected visit-level scores instead of guessing.
        uncertainDays++;
        if (day.rawProfit > dailyPeak) {
          dailyPeak = day.rawProfit;
          dailyPeakDate = day.date;
        }
        continue;
      }
      for (const v of day.visits) {
        v.success = v.successes > 0 || v.items > 0 || v.profit > 0;
        events.push(v);
      }
    }
    // Date order and source log order within each day.
    const resolved = events.filter(v => !withheld.has(v));
    const recordedVisits = positiveInt(store.visits);
    // If the stored totals disagree with logs, don't use fabricated slots.
    if (resolved.length > recordedVisits || explicit.length > recordedVisits) {
      return { events: [], uncertainDays: uncertainDays + 1, dailyPeak, dailyPeakDate, recordedVisits };
    }
    return { events: resolved, uncertainDays, dailyPeak, dailyPeakDate, recordedVisits };
  }

  const ranks = [
    [80, "SS", "最優先店舗", "eval-ss"], [60, "S", "安定優良店舗", "eval-s"],
    [50, "A", "行くべき店舗", "eval-a"], [35, "B", "立ち寄り推奨", "eval-mid"],
    [20, "C", "優先度低め", "eval-c"], [0, "D", "スキップ推奨", "eval-bad"]
  ];

  // Keep the direction and its explanation together: the UI shows these exact
  // two five-visit windows and the criteria that actually triggered the badge.
  function compareTrend(events, adjusted, coverage, uncertainDays) {
    if (events.length < 10 || coverage < 0.9 || uncertainDays) return null;
    const window = (visits, profits) => ({
      count: visits.length,
      successes: visits.filter(e => e.success).length,
      average: mean(profits),
      start: visits[0].date,
      end: visits[visits.length - 1].date
    });
    const past = window(events.slice(-10, -5), adjusted.slice(-10, -5));
    const recent = window(events.slice(-5), adjusted.slice(-5));
    const profitChange = (adjusted.slice(-5).reduce((sum, p) => sum + p, 0) -
      adjusted.slice(-10, -5).reduce((sum, p) => sum + p, 0)) / 5;
    // Both windows contain exactly five visits. Integer percentage points
    // avoid floating point ambiguity at the 20-point threshold.
    const rateChange = (recent.successes - past.successes) * 20;
    const upProfit = profitChange >= 2000 && rateChange >= 0;
    const upRate = rateChange >= 20 && profitChange >= 0;
    const downProfit = profitChange <= -2000 && rateChange <= 0;
    const downRate = rateChange <= -20 && profitChange <= 0;
    const direction = upProfit || upRate ? "up" : downProfit || downRate ? "down" : "";
    if (!direction) return null;
    return {
      direction,
      label: direction === "up" ? "📈 好調" : "📉 不調",
      past,
      recent,
      profitChange,
      rateChange,
      byProfit: direction === "up" ? upProfit : downProfit,
      byRate: direction === "up" ? upRate : downRate
    };
  }
  function evaluate(store, source, dwellRecords = []) {
    const history = visitHistory(store, source, dwellRecords);
    const { events, recordedVisits } = history, n = events.length;
    const profits = events.map(e => e.profit);
    const adjustment = profitAdjustment(profits);
    const { cap, adjustedCount, positiveCount, adjusted } = adjustment;
    const stable = adjustment.average;
    const successRate = n ? events.filter(e => e.success).length / n : 0;
    const recent = events.slice(-5);
    const recentRate = recent.length ? recent.filter(e => e.success).length / recent.length : 0;
    // Use the same all-history cap for both five-visit windows, so trends
    // compare like for like rather than rewarding an isolated recent jackpot.
    const recentAverage = mean(adjusted.slice(-5));
    const positiveAdjusted = adjusted.filter(p => p > 0);
    const positiveMean = mean(positiveAdjusted);
    const dispersion = positiveMean === null ? null : mean(positiveAdjusted.map(p => Math.abs(p - positiveMean)));
    // Failed visits already affect both success rate and profit per visit.
    // Measure variability among profitable visits and require repetition
    // before awarding full consistency points (one lucky visit is not stable).
    const consistency = positiveMean > 0
      ? clamp(1 - dispersion / positiveMean) * clamp(positiveCount / 3) : 0;
    let streak = 0;
    const last = events[n - 1];
    if (last) {
      for (let i = n - 1; i >= 0 && events[i].success === last.success; i--) streak++;
    }
    const coverage = recordedVisits ? n / recordedVisits : 0;
    // Unknown visit-level evidence is deliberately not replaced by zero.
    const reliable = n >= 3 && coverage >= 0.7;
    const provisional = reliable && (n < 5 || coverage < 0.9 || history.uncertainDays > 0);
    const points = {
      success: 30 * successRate,
      typical: 30 * clamp((stable || 0) / 10000),
      consistency: 15 * consistency,
      recent: 7.5 * recentRate + 7.5 * clamp((recentAverage || 0) / 10000),
      streak: n && !history.uncertainDays ? 10 * (last.success ? 1 : clamp(1 - streak / 5)) : 0
    };
    const rawScore = Math.round(Object.values(points).reduce((a, b) => a + b, 0));
    // Collect the exact eligibility restrictions used to compute the score,
    // not an independent UI-only estimate. Caps follow the rank thresholds.
    const limits = [];
    const addLimit = (max, label, reasons) => {
      const missing = reasons.filter(Boolean);
      if (missing.length) limits.push({ max, label, reasons: missing });
    };
    addLimit(49, "Aランクの条件未達", [
      stable < 3000 ? "安定利益3,000円未満" : "",
      successRate < 0.4 ? "成功率40%未満" : ""
    ]);
    addLimit(59, "Sランクの条件未達", [
      stable < 5000 ? "安定利益5,000円未満" : "",
      successRate < 0.55 ? "成功率55%未満" : ""
    ]);
    addLimit(79, "SSランクの条件未達", [
      stable < 8000 ? "安定利益8,000円未満" : "",
      successRate < 0.7 ? "成功率70%未満" : "",
      n < 10 ? "判定可能な訪問10回未満" : ""
    ]);
    if (provisional) addLimit(59, "暫定評価", [
      n < 5 ? "判定可能な訪問5回未満" : "",
      coverage < 0.9 ? "判定できる訪問が90%未満" : "",
      history.uncertainDays > 0 ? "訪問別に区別できない記録あり" : ""
    ]);
    if (positiveCount < 2) addLimit(34, "利益実績が少ない", [
      "利益が出た訪問が2回未満"
    ]);
    if (positiveCount === 1 && adjustedCount > 0 && successRate < 0.3) addLimit(19, "単発の爆益を制限", [
      "利益が出た訪問が1回だけ", "爆益補正あり", "成功率30%未満"
    ]);
    const scoreCap = Math.min(100, ...limits.map(l => l.max));
    const score = Math.min(rawScore, scoreCap);
    const scoreLimits = limits.filter(l => l.max === scoreCap);
    const holdReasons = [
      n < 3 ? "判定可能な訪問が3回未満" : "",
      coverage < 0.7 ? "判定できる訪問が全訪問の70%未満" : ""
    ].filter(Boolean);
    const rank = reliable ? ranks.find(([min]) => score >= min) : null;
    const boom = events.filter(e => e.profit >= 50000);
    const high = events.filter(e => e.profit >= 30000);
    const maxProfit = n ? Math.max(...profits) : null;
    const jackpot = maxProfit >= 200000 ? "💎 特大爆益" : maxProfit >= 100000 ? "👑 超爆益" :
      maxProfit >= 50000 ? "🔥 爆益" : maxProfit >= 30000 ? "💰 高利益" : "";
    const trendDetail = compareTrend(events, adjusted, coverage, history.uncertainDays);
    const trend = trendDetail?.label || "";
    return {
      ...history, stable, successRate, recentAverage, recentRate, dispersion, cap, adjustedCount, positiveCount, streak,
      successfulStreak: !!last?.success, coverage, reliable, provisional,
      score: reliable ? score : null, rawScore, scoreCap, scoreLimits, holdReasons, rank: rank?.[1] || "",
      label: rank ? rank[1] + "｜" + rank[2] : "評価保留｜データ不足",
      class: rank?.[3] || "eval-new", points, maxProfit, jackpot,
      boomCount: boom.length, highCount: high.length,
      lastBoomDate: boom.at(-1)?.date || "", lastHighDate: high.at(-1)?.date || "",
      trend, trendDetail
    };
  }

  function evaluateAll(stores, logs, dwellRecords = []) {
    const grouped = new Map();
    for (const log of logs) {
      const id = String(log.storeId);
      if (!grouped.has(id)) grouped.set(id, []);
      grouped.get(id).push(log);
    }
    const dwells = new Map();
    for (const d of dwellRecords) {
      if (!d) continue;
      const id = String(d.storeId);
      if (!dwells.has(id)) dwells.set(id, []);
      dwells.get(id).push(d);
    }
    return new Map(stores.map(s => [String(s.id), evaluate(s, grouped.get(String(s.id)) || [], dwells.get(String(s.id)) || [])]));
  }
  root.SedoriStoreInsights = { categoryHistory, visitHistory, evaluate, evaluateAll, median, profitAdjustment };
})(globalThis);
