//! PDF page geometry (Phase 3.3, moved from `web-src/pdfgeo.js`): text items → lines, N columns, reading order, paragraphs, tables.
//! Pure arithmetic over text items that PDF.js delivers (already NFKC-normalised, rotated stamps removed by the caller).
//! Units are PDF points, origin bottom-left for items (as PDF.js); paragraph boxes are returned with a top-left origin.

type Run = (bool, Vec<Seg>, std::collections::BTreeMap<usize, Vec<Seg>>);
use serde_json::{json, Value};

#[derive(Clone, Debug)]
pub struct Item { pub s: String, pub x: f64, pub y: f64, pub w: f64, pub fs: f64 }
struct Row { y: f64, items: Vec<Item>, fs: f64 }

#[derive(Clone, Debug)]
pub struct Seg { pub y: f64, pub x0: f64, pub x1: f64, pub fs: f64, pub txt: String, pub raw: String, pub rtl: bool, pub chars: usize, pub col: String, pub cuts: Vec<(usize, f64)> }

fn nonblank(s: &str) -> bool { s.chars().any(|c| !c.is_whitespace()) }
pub fn is_arabic(t: &str) -> bool {
    let (mut a, mut l) = (0, 0);
    for c in t.chars().take(4000) { if ('\u{0600}'..='\u{06FF}').contains(&c) { a += 1 } else if c.is_ascii_alphabetic() { l += 1 } }
    a > l
}
pub fn median(v: &[f64]) -> f64 { if v.is_empty() { return 0.0 } let mut a = v.to_vec(); a.sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal)); a[a.len() >> 1] }
fn collapse(s: &str) -> String { s.split_whitespace().collect::<Vec<_>>().join(" ") }


fn is_mark(c: char) -> bool { ('\u{064B}'..='\u{0652}').contains(&c) || c == '\u{0670}' }
fn is_letter(c: char) -> bool { ('\u{0621}'..='\u{064A}').contains(&c) || c == '\u{0671}' }
/// Vowel marks / shadda drawn as their own tiny text items are put back into the word they belong to (same rule as `attachMarks` in pdfgeo.js).
fn attach_marks(items: &[Item]) -> Vec<Item> {
    let is_mark_only = |s: &str| !s.is_empty() && s.chars().all(is_mark);
    let mut base: Vec<Item> = items.iter().filter(|i| !is_mark_only(&i.s)).cloned().collect();
    let marks: Vec<&Item> = items.iter().filter(|i| is_mark_only(&i.s)).collect();
    if marks.is_empty() { return items.to_vec() }
    let mut kept: Vec<Item> = Vec::new();
    for m in marks {
        let cx = m.x + m.w / 2.0;
        let (mut best, mut bd): (Option<usize>, f64) = (None, 1e9);
        for (bi, b) in base.iter().enumerate() {
            if !b.s.chars().any(is_letter) || (b.y - m.y).abs() > b.fs * 1.2 { continue }
            let d = if cx < b.x { b.x - cx } else if cx > b.x + b.w { cx - (b.x + b.w) } else { 0.0 };
            if d < bd { bd = d; best = Some(bi); }
        }
        let bi = match best { Some(bi) if bd <= base[bi].fs * 0.6 => bi, _ => { kept.push(m.clone()); continue } };
        let b = &base[bi];
        let mut ch: Vec<char> = b.s.chars().collect();
        let pos: Vec<usize> = ch.iter().enumerate().filter(|(_, c)| is_letter(**c)).map(|(i, _)| i).collect();
        let n = pos.len();
        let (mut k, mut kd) = (0usize, 1e9f64);
        for i in 0..n { let xi = b.x + b.w - (i as f64 + 0.5) * b.w / n as f64; let dd = (xi - cx).abs(); if dd < kd { kd = dd; k = i; } }
        let mut at = pos[k] + 1;
        while at < ch.len() && !is_letter(ch[at]) && is_mark(ch[at]) { at += 1 }
        for (o, c) in m.s.chars().enumerate() { ch.insert(at + o, c) }
        base[bi].s = ch.into_iter().collect();
    }
    base.extend(kept);
    base
}

fn prep(items: &[Item]) -> Vec<Row> {
    let mut its: Vec<Item> = attach_marks(items);
    its.sort_by(|a, b| b.y.partial_cmp(&a.y).unwrap_or(std::cmp::Ordering::Equal).then(a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal)));
    let mut rows: Vec<Row> = Vec::new();
    for it in its {
        let mut found: Option<usize> = None;
        let n = rows.len();
        let mut i = n as i64 - 1;
        while i >= 0 && i >= n as i64 - 6 {
            let r = &rows[i as usize];
            if (r.y - it.y).abs() <= f64::max(1.5, r.fs.min(it.fs) * 0.45) { found = Some(i as usize); break }
            i -= 1;
        }
        let k = match found { Some(k) => k, None => { rows.push(Row { y: it.y, items: vec![], fs: 0.0 }); rows.len() - 1 } };
        rows[k].fs = rows[k].fs.max(it.fs);
        rows[k].items.push(it);
    }
    rows.sort_by(|a, b| b.y.partial_cmp(&a.y).unwrap_or(std::cmp::Ordering::Equal));
    rows
}

fn make_seg(its: &[Item], y: f64, arabic: bool, col: &str) -> Vec<Seg> {
    let max_gap = if col == "W" { 3.0 } else { 1e9 };
    let mut v: Vec<&Item> = its.iter().collect();
    v.sort_by(|a, b| if arabic { b.x.partial_cmp(&a.x) } else { a.x.partial_cmp(&b.x) }.unwrap_or(std::cmp::Ordering::Equal));
    let mut out: Vec<Seg> = Vec::new();
    for it in v {
        if let Some(cur) = out.last_mut() { if !nonblank(&it.s) { cur.raw.push_str(&it.s); continue } }
        let (gap, fs) = match out.last() { Some(c) => ((if arabic { c.x0 - (it.x + it.w) } else { it.x - c.x1 }), it.fs.max(c.fs)), None => (0.0, it.fs) };
        if out.is_empty() || gap > fs * max_gap {
            out.push(Seg { y, x0: it.x, x1: it.x + it.w, fs: it.fs, txt: String::new(), raw: it.s.clone(), rtl: arabic, chars: it.s.chars().count(), col: col.to_owned(), cuts: vec![] });
        } else {
            let cur = out.last_mut().unwrap();
            let need_space = gap > fs * 0.12 && !cur.raw.chars().last().map(|c| c.is_whitespace()).unwrap_or(false) && !it.s.chars().next().map(|c| c.is_whitespace()).unwrap_or(false);
            if gap > fs * 1.2 && nonblank(&it.s) { cur.cuts.push((cur.raw.chars().count() + usize::from(need_space), if arabic { it.x + it.w } else { it.x })) }
            if need_space { cur.raw.push(' ') }
            cur.raw.push_str(&it.s);
            cur.x0 = cur.x0.min(it.x); cur.x1 = cur.x1.max(it.x + it.w); cur.fs = cur.fs.max(it.fs); cur.chars += it.s.chars().count();
        }
    }
    out
}

/// One page → text segments (a line, or one column's part of a line) with a column mark `W` or `C<n>`.
pub fn page_lines(items: &[Item], vw: f64, vh: f64) -> Vec<Seg> {
    let rows = prep(items);
    let bin = 2.0f64; let nb = ((vw / bin).ceil() as usize).max(1);
    let edge = |r: &Row| r.y > vh * 0.9 || r.y < vh * 0.1;
    let body: Vec<&Row> = rows.iter().filter(|r| !edge(r)).collect();
    let mut gut: Vec<(f64, f64)> = Vec::new();
    if body.len() >= 10 {
        let mut cov = vec![0usize; nb];
        let (mut lo, mut hi) = (nb as i64, -1i64);
        let mut fsl = Vec::new();
        for row in &body {
            let mut mark = vec![false; nb]; fsl.push(row.fs);
            for it in &row.items {
                if !nonblank(&it.s) { continue }
                let a = ((it.x / bin).floor().max(0.0)) as usize; let b = (((it.x + it.w) / bin).floor().min(nb as f64 - 1.0)).max(0.0) as usize;
                for m in mark.iter_mut().take(b + 1).skip(a) { *m = true }
            }
            for i in 0..nb { if mark[i] { cov[i] += 1; if (i as i64) < lo { lo = i as i64 }; if (i as i64) > hi { hi = i as i64 } } }
        }
        let fs0 = { let m = median(&fsl); if m == 0.0 { 10.0 } else { m } };
        let min_w = f64::max(12.0, fs0 * 1.2);
        let thr = usize::max(1, (body.len() as f64 * 0.12).floor() as usize);
        let mut run: i64 = -1;
        let mut i = lo;
        while i <= hi + 1 {
            let empty = i <= hi && cov[i as usize] <= thr;
            if empty && run < 0 { run = i }
            if !empty && run >= 0 { if (i - run) as f64 * bin >= min_w && run > lo { gut.push((run as f64 * bin, i as f64 * bin)) } run = -1 }
            i += 1;
        }
        if gut.len() > 5 { gut.clear() }
    }
    let col_of = |it: &Item| { let c = it.x + it.w / 2.0; gut.iter().filter(|g| c > (g.0 + g.1) / 2.0).count() };
    let crosses = |it: &Item| gut.iter().any(|g| it.x < g.1 - 1.0 && it.x + it.w > g.0 + 1.0);
    let kind = |row: &Row| -> char {
        if gut.is_empty() || edge(row) { return 'X' }
        let mut seen: Vec<usize> = Vec::new();
        for it in &row.items { if !nonblank(&it.s) { continue }; if crosses(it) { return 'X' }; let c = col_of(it); if !seen.contains(&c) { seen.push(c) } }
        if seen.len() >= 2 { 'S' } else { 'O' }
    };
    let body_n = body.len() as f64;
    let mut regions: Vec<(usize, usize)> = Vec::new();
    let (mut start, mut last_s, mut s_count) = (-1i64, -1i64, 0usize);
    let close = |start: &mut i64, last_s: &mut i64, s_count: &mut usize, regions: &mut Vec<(usize, usize)>| {
        if *start >= 0 && *s_count >= 3 && *s_count as f64 >= body_n * 0.2 { regions.push((*start as usize, *last_s as usize)) }
        *start = -1; *last_s = -1; *s_count = 0;
    };
    for (i, row) in rows.iter().enumerate() {
        match kind(row) { 'X' => close(&mut start, &mut last_s, &mut s_count, &mut regions), 'S' => { if start < 0 { start = i as i64 } last_s = i as i64; s_count += 1 } _ => {} }
    }
    close(&mut start, &mut last_s, &mut s_count, &mut regions);
    let in_region = |i: usize| regions.iter().any(|r| i >= r.0 && i <= r.1);
    let mut segs: Vec<Seg> = Vec::new();
    for (i, row) in rows.iter().enumerate() {
        let arabic = is_arabic(&row.items.iter().map(|x| x.s.as_str()).collect::<String>());
        if in_region(i) && kind(row) != 'X' {
            let mut by: std::collections::BTreeMap<usize, Vec<Item>> = Default::default();
            for it in &row.items { by.entry(col_of(it)).or_default().push(it.clone()) }
            for (c, v) in by { segs.extend(make_seg(&v, row.y, arabic, &format!("C{c}"))) }
        } else { segs.extend(make_seg(&row.items, row.y, arabic, "W")) }
    }
    for s in segs.iter_mut() { s.txt = collapse(&s.raw) }
    segs.into_iter().filter(|s| !s.txt.is_empty()).collect()
}

/// Wide stretches read straight down; column stretches read column by column (right to left for Arabic).
pub fn reading_order(segs: &[Seg]) -> Vec<Vec<Seg>> {
    let mut all: Vec<Seg> = segs.to_vec();
    all.sort_by(|a, b| b.y.partial_cmp(&a.y).unwrap_or(std::cmp::Ordering::Equal));
    if !all.iter().any(|s| s.col != "W") { return vec![all] }
    let rtl = is_arabic(&all.iter().take(40).map(|s| s.txt.as_str()).collect::<Vec<_>>().join(" "));
    let ci = |c: &str| -> usize { c[1..].parse().unwrap_or(0) };
    let mut cols: Vec<Vec<Seg>> = Vec::new();
    let mut run: Option<Run> = None;
    let flush = |run: &mut Option<Run>, cols: &mut Vec<Vec<Seg>>| {
        if let Some((wide, w, n)) = run.take() {
            if wide { cols.push(w) } else { let mut ks: Vec<usize> = n.keys().copied().collect(); ks.sort(); if rtl { ks.reverse() } for k in ks { if !n[&k].is_empty() { cols.push(n[&k].clone()) } } }
        }
    };
    for s in all {
        let wide = s.col == "W";
        if run.as_ref().map(|r| r.0 != wide).unwrap_or(true) { flush(&mut run, &mut cols); run = Some((wide, vec![], Default::default())) }
        let r = run.as_mut().unwrap();
        if wide { r.1.push(s) } else { r.2.entry(ci(&s.col)).or_default().push(s) }
    }
    flush(&mut run, &mut cols);
    cols
}

struct Group { y: f64, ix: Vec<usize>, cells: Vec<(String, f64)>, fs: f64 }
fn cells_of(s: &Seg) -> Vec<(String, f64)> {
    let raw: Vec<char> = s.raw.chars().collect();
    let (mut out, mut prev, mut start_x) = (Vec::new(), 0usize, if s.rtl { s.x1 } else { s.x0 });
    for (at, x) in &s.cuts { let at = (*at).min(raw.len()); out.push((collapse(&raw[prev.min(at)..at].iter().collect::<String>()), start_x)); prev = at; start_x = *x }
    out.push((collapse(&raw[prev.min(raw.len())..].iter().collect::<String>()), start_x));
    out.into_iter().filter(|c| !c.0.is_empty()).collect()
}
/// index of the first seg of a table → rows; later segs of the same table → skip
fn table_runs(col: &[Seg]) -> std::collections::HashMap<usize, Option<Vec<Vec<String>>>> {
    let mut groups: Vec<Group> = Vec::new();
    for (k, s) in col.iter().enumerate() {
        let same = groups.last().map(|g| (g.y - s.y).abs() < 0.6).unwrap_or(false);
        if !same { groups.push(Group { y: s.y, ix: vec![], cells: vec![], fs: s.fs }) }
        let g = groups.last_mut().unwrap(); g.ix.push(k); g.cells.extend(cells_of(s));
    }
    let aligned = |a: &Group, b: &Group| { if a.cells.len() != b.cells.len() { return false } let tol = f64::max(8.0, a.fs * 1.5); a.cells.iter().zip(&b.cells).all(|(p, q)| (p.1 - q.1).abs() <= tol) };
    let mut res = std::collections::HashMap::new();
    let mut i = 0;
    while i < groups.len() {
        if groups[i].cells.len() < 2 { i += 1; continue }
        let mut j = i + 1;
        while j < groups.len() && aligned(&groups[j - 1], &groups[j]) && groups[j - 1].y - groups[j].y < groups[j].fs * 3.2 { j += 1 }
        if j - i >= 2 {
            let rows: Vec<Vec<String>> = (i..j).map(|q| groups[q].cells.iter().map(|c| c.0.clone()).collect()).collect();
            let mut first = true;
            for g in groups.iter().take(j).skip(i) { for k in &g.ix { if first { res.insert(*k, Some(rows.clone())); first = false } else { res.insert(*k, None); } } }
        }
        i = j;
    }
    res
}

#[derive(Clone, Debug, Default)]
pub struct Para { pub fig: Option<usize>, pub head: bool, pub lvl: u8, pub li: bool, pub cont: bool, pub txt: String, pub tbl: Option<Vec<Vec<String>>>, pub l: f64, pub r: f64, pub t: f64, pub b: f64, pub fs: f64, pub rtl: bool, last_y: f64, touched: bool }

fn ends_with_any(t: &str, set: &str) -> bool { t.chars().last().map(|c| set.contains(c)).unwrap_or(false) }

pub fn paragraphs(segs: &[Seg], ph: f64, body: f64, pitch: f64) -> Vec<Para> {
    let mut out: Vec<Para> = Vec::new();
    for col in reading_order(segs) {
        let tbl = if col.iter().all(|s| s.col == "W") { table_runs(&col) } else { Default::default() };
        let left = col.iter().fold(1e9f64, |m, s| m.min(s.x0)); let right = col.iter().fold(0f64, |m, s| m.max(s.x1));
        let rtl = is_arabic(&col.iter().take(30).map(|s| s.txt.as_str()).collect::<Vec<_>>().join(" "));
        let mut cur: Option<usize> = None; let mut prev: Option<&Seg> = None;
        let boxit = |p: &mut Para, s: &Seg| {
            let tp = ph - (s.y + s.fs * 0.82); let bt = ph - (s.y - s.fs * 0.25);
            if !p.touched { p.l = 1e9; p.r = 0.0; p.t = 1e9; p.b = -1e9; p.fs = 0.0; p.touched = true }
            p.l = p.l.min(s.x0); p.r = p.r.max(s.x1); p.t = p.t.min(tp); p.b = p.b.max(bt); p.fs = p.fs.max(s.fs); p.rtl = rtl;
        };
        for (k, s) in col.iter().enumerate() {
            match tbl.get(&k) {
                Some(None) => continue,
                Some(Some(rows)) => {
                    let mut p = Para { tbl: Some(rows.clone()), txt: rows.iter().map(|r| r.join(" ")).collect::<Vec<_>>().join(" "), ..Default::default() };
                    let mut k2 = k;
                    loop { boxit(&mut p, &col[k2]); k2 += 1; if !matches!(tbl.get(&k2), Some(None)) { break } }
                    out.push(p); cur = None; prev = None; continue;
                }
                None => {}
            }
            let big = s.fs / body; let len = s.txt.chars().count();
            let is_head = (big >= 1.22 && len < 140) || (big >= 1.12 && len < 70 && !ends_with_any(&s.txt, ".,،;:"));
            let bullet = len > 3 && is_bullet(&s.txt);
            let line_h = prev.map(|p| p.y - s.y).unwrap_or(0.0);
            let gap = prev.is_some() && line_h > f64::max(pitch * 1.42, s.fs * 1.25);
            let indent = if rtl { (right - s.x1) > s.fs * 0.9 } else { (s.x0 - left) > s.fs * 0.9 };
            let prev_short = prev.map(|p| (if rtl { p.x0 - left } else { right - p.x1 }) > (right - left) * 0.25 && ends_with_any(&p.txt, ".!?؟:”\"»)")).unwrap_or(false);
            let size_shift = prev.map(|p| (p.fs - s.fs).abs() > 1.2).unwrap_or(false);
            if is_head {
                let lvl = if big >= 1.7 { 1 } else if big >= 1.35 { 2 } else { 3 };
                if let Some(c) = cur.filter(|c| out[*c].head && out[*c].lvl == lvl && (out[*c].last_y - s.y).abs() < s.fs * 1.9) { out[c].txt.push(' '); out[c].txt.push_str(&s.txt); out[c].last_y = s.y; let mut p = std::mem::take(&mut out[c]); boxit(&mut p, s); out[c] = p; }
                else { let mut p = Para { head: true, lvl, txt: s.txt.clone(), last_y: s.y, ..Default::default() }; boxit(&mut p, s); out.push(p); cur = Some(out.len() - 1) }
            } else if cur.map(|c| out[c].head).unwrap_or(true) || gap || indent || bullet || prev_short || size_shift {
                let mut p = Para { li: bullet, txt: s.txt.clone(), cont: k == 0 && !bullet && !indent, ..Default::default() }; boxit(&mut p, s); out.push(p); cur = Some(out.len() - 1);
            } else if let Some(c) = cur {
                let t = out[c].txt.clone();
                let hy = t.ends_with('-') && t.chars().rev().nth(1).map(|x| x.is_ascii_alphabetic()).unwrap_or(false) && s.txt.chars().next().map(|x| x.is_ascii_lowercase()).unwrap_or(false);
                out[c].txt = if hy { format!("{}{}", &t[..t.len() - 1], s.txt) } else { format!("{t} {}", s.txt) };
                let mut p = std::mem::take(&mut out[c]); boxit(&mut p, s); out[c] = p;
            }
            prev = Some(s);
        }
    }
    out
}
fn is_bullet(t: &str) -> bool {
    let c: Vec<char> = t.chars().collect();
    let sp = |i: usize| c.get(i).map(|x| x.is_whitespace()).unwrap_or(false) && c.get(i + 1..).map(|r| r.iter().any(|x| !x.is_whitespace())).unwrap_or(false);
    if c.is_empty() { return false }
    if "•●▪◦‣·-–—*".contains(c[0]) && sp(1) { return true }
    // (n) / n. / n) with one or two digits, or a single lowercase letter followed by . or )
    let mut i = 0; if c[0] == '(' { i = 1 }
    let d = c[i..].iter().take_while(|x| x.is_ascii_digit()).count();
    if (1..=2).contains(&d) { let j = i + d; if matches!(c.get(j), Some('.') | Some(')')) && sp(j + 1) { return true } }
    if c[0].is_ascii_lowercase() && matches!(c.get(1), Some('.') | Some(')')) && sp(2) { return true }
    false
}

pub fn body_stats(pages: &[Vec<Seg>]) -> (f64, f64) {
    let mut sizes: Vec<(f64, usize)> = Vec::new();
    for p in pages { for s in p { let k = (s.fs * 2.0).round() / 2.0; match sizes.iter_mut().find(|e| e.0 == k) { Some(e) => e.1 += s.chars, None => sizes.push((k, s.chars)) } } }
    let (mut body, mut bc) = (12.0, 0usize);
    for (k, n) in &sizes { if *n > bc { bc = *n; body = *k } }
    let mut deltas = Vec::new();
    for p in pages { for c in reading_order(p) { for i in 1..c.len() { let d = c[i - 1].y - c[i].y; if d > 0.0 && d < body * 2.6 && (c[i].fs - body).abs() < 1.5 && (c[i - 1].fs - body).abs() < 1.5 { deltas.push(d) } } } }
    let m = median(&deltas);
    (body, f64::max(if m == 0.0 { body * 1.3 } else { m }, body * 1.05))
}

// ---------------------------------------------------------------- JSON ops

fn items_of(v: &Value) -> Vec<Item> {
    v.as_array().map(|a| a.iter().filter_map(|i| Some(Item { s: i["s"].as_str()?.to_owned(), x: i["x"].as_f64()?, y: i["y"].as_f64()?, w: i["w"].as_f64().unwrap_or(0.0), fs: i["fs"].as_f64().unwrap_or(10.0) })).collect()).unwrap_or_default()
}
fn seg_json(s: &Seg) -> Value { json!({"y": s.y, "x0": s.x0, "x1": s.x1, "fs": s.fs, "txt": s.txt, "raw": s.raw, "rtl": s.rtl, "chars": s.chars, "col": s.col, "cuts": s.cuts.iter().map(|c| json!([c.0, c.1])).collect::<Vec<_>>()}) }
fn segs_of(v: &Value) -> Vec<Seg> {
    v.as_array().map(|a| a.iter().map(|s| Seg { y: s["y"].as_f64().unwrap_or(0.0), x0: s["x0"].as_f64().unwrap_or(0.0), x1: s["x1"].as_f64().unwrap_or(0.0), fs: s["fs"].as_f64().unwrap_or(10.0), txt: s["txt"].as_str().unwrap_or("").to_owned(), raw: s["raw"].as_str().unwrap_or("").to_owned(), rtl: s["rtl"].as_bool().unwrap_or(false), chars: s["chars"].as_u64().unwrap_or(0) as usize, col: s["col"].as_str().unwrap_or("W").to_owned(), cuts: s["cuts"].as_array().map(|c| c.iter().map(|p| (p[0].as_u64().unwrap_or(0) as usize, p[1].as_f64().unwrap_or(0.0))).collect()).unwrap_or_default() }).collect()).unwrap_or_default()
}
fn figs_of(v: &Value) -> Vec<[f64; 4]> { v.as_array().map(|a| a.iter().map(|f| [f["l"].as_f64().unwrap_or(0.0), f["r"].as_f64().unwrap_or(0.0), f["t"].as_f64().unwrap_or(0.0), f["b"].as_f64().unwrap_or(0.0)]).collect()).unwrap_or_default() }
fn para_json(p: &Para) -> Value {
    json!({"fig": p.fig, "head": p.head, "lvl": p.lvl, "li": p.li, "cont": p.cont, "txt": p.txt, "tbl": p.tbl, "l": p.l, "r": p.r, "t": p.t, "b": p.b, "fs": p.fs, "rtl": p.rtl})
}

/// Figures (picture boxes, top-left origin) are placed into the reading order: before the first paragraph that starts below the figure's top edge
/// in the same horizontal band; figures with no such paragraph go after the last one.
pub fn place_figures(mut paras: Vec<Para>, figs: &[[f64; 4]], page_w: f64) -> Vec<Para> {
    let mut order: Vec<usize> = (0..figs.len()).collect();
    order.sort_by(|a, b| figs[*a][2].partial_cmp(&figs[*b][2]).unwrap_or(std::cmp::Ordering::Equal));
    for fi in order {
        let [l, r, t, b] = figs[fi];
        let wide = (r - l) >= page_w * 0.6;
        let at = paras.iter().position(|p| p.fig.is_none() && p.t >= t - 2.0 && (wide || { let ov = (p.r.min(r) - p.l.max(l)).max(0.0); ov >= 0.4 * (p.r - p.l).min(r - l).max(1.0) })).unwrap_or(paras.len());
        paras.insert(at, Para { fig: Some(fi), l, r, t, b, ..Default::default() });
    }
    paras
}

/// ops: `pdf_lines` (pages of items → segs), `pdf_stats` (pages of segs → body size and line pitch), `pdf_paras` (pages of segs + stats → paragraphs),
/// `pdf_blocks` (one page of items → paragraphs, for the translation overlay and read-aloud).
pub fn process(op: &str, req: &Value) -> Option<Result<Value, String>> {
    let pages = req["pages"].as_array();
    Some(Ok(match op {
        "pdf_lines" => json!({"ok": true, "pages": pages?.iter().map(|p| json!({"segs": page_lines(&items_of(&p["items"]), p["w"].as_f64().unwrap_or(595.0), p["h"].as_f64().unwrap_or(842.0)).iter().map(seg_json).collect::<Vec<_>>()})).collect::<Vec<_>>()}),
        "pdf_stats" => { let (b, p) = body_stats(&pages?.iter().map(|p| segs_of(&p["segs"])).collect::<Vec<_>>()); json!({"ok": true, "body": b, "pitch": p}) }
        "pdf_paras" => { let (body, pitch) = (req["body"].as_f64().unwrap_or(12.0), req["pitch"].as_f64().unwrap_or(15.0)); json!({"ok": true, "pages": pages?.iter().map(|p| json!({"paras": place_figures(paragraphs(&segs_of(&p["segs"]), p["h"].as_f64().unwrap_or(842.0), body, pitch), &figs_of(&p["figs"]), p["w"].as_f64().unwrap_or(595.0)).iter().map(para_json).collect::<Vec<_>>()})).collect::<Vec<_>>()}) }
        "pdf_blocks" => {
            let (w, h) = (req["w"].as_f64().unwrap_or(595.0), req["h"].as_f64().unwrap_or(842.0));
            let segs: Vec<Seg> = page_lines(&items_of(&req["items"]), w, h).into_iter().filter(|s| { let edge = s.y > h * 0.93 || s.y < h * 0.05; !(edge && is_page_number(&s.txt)) }).collect();
            let (b, p) = body_stats(std::slice::from_ref(&segs));
            let paras: Vec<Value> = paragraphs(&segs, h, b, p).iter().filter(|p| has_two_letters(&p.txt)).map(para_json).collect();
            json!({"ok": true, "blocks": paras})
        }
        _ => return None,
    }))
}
fn is_page_number(t: &str) -> bool {
    let c: String = t.chars().filter(|x| !"-–—".contains(*x) && !x.is_whitespace()).collect();
    !c.is_empty() && (c.len() <= 4 && c.chars().all(|x| x.is_ascii_digit()) || c.len() <= 6 && c.chars().all(|x| "ivxlcIVXLC".contains(x)))
}
fn has_two_letters(t: &str) -> bool { let mut n = 0; for c in t.chars() { if c.is_alphabetic() { n += 1; if n >= 2 { return true } } else { n = 0 } } false }

#[cfg(test)]
mod tests {
    use super::*;
    fn it(s: &str, x: f64, y: f64, w: f64) -> Item { Item { s: s.into(), x, y, w, fs: 11.0 } }
    // SYNTHETIC items: same cases as scripts/test-pdf-geo.js (JS path) so both layout paths agree.
    #[test]
    fn mark_only_item_joins_its_word_and_split_words_keep_order() {
        let v = vec![it("إنه", 500.0, 700.0, 24.0), Item { s: "\u{0651}".into(), x: 510.0, y: 712.0, w: 4.0, fs: 6.0 }, it("قال", 460.0, 700.0, 24.0)];
        let t: Vec<String> = page_lines(&v, 600.0, 800.0).iter().map(|s| s.txt.clone()).collect();
        assert_eq!(t.len(), 1, "{t:?}");
        assert!(!t[0].contains(" \u{0651}") && t[0].contains('\u{0651}'), "{t:?}");
        assert_eq!(t[0].replace('\u{0651}', ""), "إنه قال");
        let w = vec![it("الجزء", 500.0, 700.0, 40.0), it("الأول", 450.0, 700.0, 36.0), it("من", 420.0, 700.0, 20.0)];
        assert_eq!(page_lines(&w, 600.0, 800.0)[0].txt, "الجزء الأول من");
    }
    #[test]
    fn two_columns_read_left_then_right() {
        let mut v = Vec::new();
        for r in 0..12 { let y = 700.0 - r as f64 * 16.0; v.push(it(&format!("left{r}"), 50.0, y, 200.0)); v.push(it(&format!("right{r}"), 330.0, y, 200.0)) }
        let segs = page_lines(&v, 595.0, 842.0);
        assert!(segs.iter().any(|s| s.col == "C0") && segs.iter().any(|s| s.col == "C1"));
        let cols = reading_order(&segs);
        assert!(cols[0][0].txt.starts_with("left") && cols[1][0].txt.starts_with("right"), "{:?}", cols.iter().map(|c| c[0].txt.clone()).collect::<Vec<_>>());
    }
    #[test]
    fn arabic_three_columns_read_right_to_left() {
        let mut v = Vec::new();
        for r in 0..12 { let y = 700.0 - r as f64 * 16.0; for (c, x) in [(0, 50.0), (1, 230.0), (2, 410.0)] { v.push(it(&format!("عمود{c}سطر{r}"), x, y, 130.0)) } }
        let cols = reading_order(&page_lines(&v, 595.0, 842.0));
        assert_eq!(cols.len(), 3);
        assert!(cols[0][0].txt.contains("عمود2") && cols[2][0].txt.contains("عمود0"));
    }
    #[test]
    fn aligned_rows_become_a_table() {
        let mut v = vec![it("Heading of the page", 50.0, 760.0, 150.0)];
        for r in 0..3 { let y = 700.0 - r as f64 * 16.0; v.push(it(&format!("cellA{r}"), 54.0, y, 60.0)); v.push(it(&format!("cellB{r}"), 140.0, y, 60.0)) }
        let segs = page_lines(&v, 595.0, 842.0);
        let (b, p) = body_stats(std::slice::from_ref(&segs));
        let t: Vec<Para> = paragraphs(&segs, 842.0, b, p).into_iter().filter(|p| p.tbl.is_some()).collect();
        assert_eq!(t.len(), 1); assert_eq!(t[0].tbl.as_ref().unwrap().len(), 3); assert_eq!(t[0].tbl.as_ref().unwrap()[1], vec!["cellA1", "cellB1"]);
    }
    #[test]
    fn figure_goes_between_the_paragraphs_around_it() {
        let mut v = Vec::new();
        for r in 0..4 { v.push(it(&format!("above line {r} of text"), 50.0, 780.0 - r as f64 * 14.0, 200.0)) }
        for r in 0..4 { v.push(it(&format!("below line {r} of text"), 50.0, 480.0 - r as f64 * 14.0, 200.0)) }
        let segs = page_lines(&v, 595.0, 842.0);
        let (b, p) = body_stats(std::slice::from_ref(&segs));
        let paras = place_figures(paragraphs(&segs, 842.0, b, p), &[[50.0, 450.0, 150.0, 330.0]], 595.0);
        let k = paras.iter().position(|p| p.fig.is_some()).unwrap();
        assert!(k > 0 && k < paras.len() - 1 && paras[k - 1].txt.contains("above") && paras[k + 1].txt.contains("below"), "{:?}", paras.iter().map(|p| (p.fig, p.txt.clone(), p.t)).collect::<Vec<_>>());
    }
    #[test]
    fn bullets() { assert!(is_bullet("• item") && is_bullet("1. one") && is_bullet("(2) two") && is_bullet("a) x") && !is_bullet("123 apples") && !is_bullet("-x")); }
}
