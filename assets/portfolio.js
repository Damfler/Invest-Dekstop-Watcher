// Shared dashboard selectors and monetary formatting.
function selected(rows) {
  return (rows || []).filter(p => selAcc === 'all' || p.account_id === selAcc);
}
function cashCode(e) {
  const code = String(e.currency || '?').toUpperCase();
  return ['RUB','RUR','SUR'].includes(code) ? 'RUB' : code;
}
function eventMoney(amount, e) {
  const code = cashCode(e);
  if (code === 'RUB') return fmt(amount, 2);
  return (streamerMode ? '•••' : amount.toLocaleString('ru-RU', {maximumFractionDigits:2})) + ' ' + esc(code);
}
function eventSum(items) {
  const groups = new Map();
  for (const e of items) {
    const code = cashCode(e);
    const value = (e.amount || e.amount_est || 0) * e.qty;
    if (value) groups.set(code, (groups.get(code) || 0) + value);
  }
  return Array.from(groups, ([currency, sum]) => eventMoney(sum, {currency})).join(' + ') || '—';
}
function calcYTM(rows) {
  let total = 0, weighted = 0;
  for (const row of rows) {
    const weight = row.qty * row.current_price;
    if (!Number.isFinite(row.ytm) || !(weight > 0)) continue;
    total += weight;
    weighted += weight * row.ytm;
  }
  return total ? weighted / total : null;
}
