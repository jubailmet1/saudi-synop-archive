// Precipitation decoder for FM-12 SYNOP (AAXX). Port of the tested Python decoder.
// Code tables: iR 1819, RRR 3590, tR 4019, 7R24 (tenths of mm, 9998 / 9999). Never guesses.
export const TR_HOURS = { 1: 6, 2: 12, 3: 18, 4: 24, 5: 1, 6: 2, 7: 3, 8: 9, 9: 15 };
export const IR_MEANING = {
  0: 'الهطول في القسمين 1 و3', 1: 'الهطول في القسم 1', 2: 'الهطول في القسم 3',
  3: 'محذوف: الكمية صفر', 4: 'محذوف: الكمية غير متاحة',
};
const isDigits = (s) => /^[0-9]+$/.test(s);
const isGroup = (t) => t.length === 5 && /^[0-9/]{5}$/.test(t);

function decodeRrr(rrr) {
  if (rrr.length !== 3 || rrr.includes('/') || !isDigits(rrr)) return [null, false, ['RRR_MISSING']];
  const n = parseInt(rrr, 10);
  if (n === 0) return [0.0, false, ['RRR000_NOT_USED_IN_WMO_TABLE']];
  if (n <= 988) return [n, false, []];
  if (n === 989) return [989, false, ['AMOUNT_IS_LOWER_BOUND']];
  if (n === 990) return [0.0, true, []];
  return [Math.round(((n - 990) / 10) * 10) / 10, false, []];
}
export function decode6(group, section) {
  const [amount, trace, flags] = decodeRrr(group.slice(1, 4));
  const period = TR_HOURS[group[4]] ?? null;
  return { section, amount, trace, period, raw: group, flags: period === null ? [...flags, 'PERIOD_UNKNOWN'] : flags };
}
export function decode7(group) {
  const v = group.slice(1, 5);
  if (v.length !== 4 || v.includes('/') || !isDigits(v)) return { section: '3-24h', amount: null, trace: false, period: 24, raw: group, flags: ['R24_MISSING'] };
  if (v === '9999') return { section: '3-24h', amount: 0, trace: true, period: 24, raw: group, flags: [] };
  if (v === '9998') return { section: '3-24h', amount: 999.8, trace: false, period: 24, raw: group, flags: ['AMOUNT_IS_LOWER_BOUND'] };
  return { section: '3-24h', amount: parseInt(v, 10) / 10, trace: false, period: 24, raw: group, flags: [] };
}

export function decodeMessage(msg) {
  const tokens = msg.trim().replace(/=+\s*$/, '').trim().split(/\s+/).filter(Boolean);
  const out = { wmo: null, day: null, hour: null, iR: null, status: 'ok', records: [], flags: [] };
  if (!tokens.length) return { ...out, status: 'malformed', flags: ['EMPTY'] };
  if (tokens[0] !== 'AAXX') return { ...out, status: 'not_aaxx' };
  if (tokens.length < 3 || tokens[1].length !== 5 || !isDigits(tokens[1])) return { ...out, status: 'malformed', flags: ['HEADER'] };
  out.wmo = tokens[2];
  let day = parseInt(tokens[1].slice(0, 2), 10); if (day > 50) day -= 50;
  out.day = day; out.hour = parseInt(tokens[1].slice(2, 4), 10);
  if (tokens.length === 3 || tokens[3].toUpperCase() === 'NIL') { out.status = 'nil'; return out; }
  if (!isGroup(tokens[3])) { out.status = 'malformed'; out.flags.push('IRIXHVV'); return out; }

  const rest = tokens.slice(3);
  const stops = rest.map((t, i) => (['333', '444', '555'].includes(t) ? i : -1)).filter((i) => i >= 0);
  const sec1 = rest.slice(0, stops.length ? stops[0] : rest.length);
  let sec3 = [];
  const i3 = rest.indexOf('333');
  if (i3 >= 0) {
    let end = rest.length;
    for (let j = i3 + 1; j < rest.length; j++) if (['444', '555'].includes(rest[j])) { end = j; break; }
    sec3 = rest.slice(i3 + 1, end);
  }
  const ir = sec1[0][0];
  out.iR = ir;
  if (!(ir in IR_MEANING) && ir !== '/') out.flags.push('IR_INVALID');

  let g6 = null;
  let body = sec1.slice(2);
  if (sec1.length > 1 && sec1[1].length === 5 && sec1[1].slice(3, 5) === '99' && body.length && body[0].startsWith('00')) body = body.slice(1);
  for (const tok of body) {
    if (!isGroup(tok)) continue;
    if (tok[0] === '6') { g6 = tok; break; }
    if ('789'.includes(tok[0])) break;
  }
  if (g6) {
    const rec = decode6(g6, '1');
    if ('234'.includes(ir)) rec.flags.push('CONTRADICTS_iR');
    out.records.push(rec);
  } else if ('01'.includes(ir)) out.flags.push('SEC1_GROUP_MISSING_BUT_iR_SAYS_INCLUDED');

  let seen55 = false, radSub = 0, g6s3 = null, ambiguous = false, g7 = null;
  for (const tok of sec3) {
    if (!isGroup(tok)) continue;
    const d = tok[0];
    if (tok.startsWith('55')) { seen55 = true; continue; }
    if (seen55 && '01234'.includes(d)) { radSub++; continue; }
    if (d === '6' && g6s3 === null) { if (seen55 && radSub > 0) ambiguous = true; g6s3 = tok; }
    else if (d === '7' && g7 === null) g7 = tok;
    else if ('89'.includes(d)) break;
  }
  if (g6s3) {
    if (ambiguous) out.flags.push('SEC3_6GROUP_AMBIGUOUS_WITH_RADIATION_NOT_DECODED');
    else {
      const rec = decode6(g6s3, '3');
      if (seen55) rec.flags.push('FOLLOWS_55_GROUP');
      if ('134'.includes(ir)) rec.flags.push('CONTRADICTS_iR');
      out.records.push(rec);
    }
  } else if ('02'.includes(ir) && sec3.length) out.flags.push('SEC3_GROUP_MISSING_BUT_iR_SAYS_INCLUDED');
  if (g7) out.records.push(decode7(g7));
  if (ir === '3') out.records.push({ section: 'iR3', amount: 0, trace: false, period: null, raw: tokens[3], flags: ['ZERO_FROM_iR3_PERIOD_UNKNOWN'] });
  if (ir === '4') out.flags.push('PRECIP_NOT_AVAILABLE_iR4');
  return out;
}
