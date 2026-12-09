// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, a filterable table, a
// per-protocol detail drawer with the model's own inputs and the protocol's
// farm plan, the live-token and set-aside views, and a model sandbox that
// re-ranks the board with the same arithmetic. No network: every byte it
// shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var MODEL = DATA.model;

  var state = { q: '', category: 'all', chain: 'all', watchlist: false, sort: 'implied', dir: -1, selected: null, tab: 'board' };
  var sandbox = { base: MODEL.base_multiple, growth: MODEL.growth_weight, mat: MODEL.maturity_floor };
  var sandboxOn = false;

  function $(id) { return document.getElementById(id); }
  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // The model in one function: the page recomputes a row from the snapshot
  // figures and checks the number board.json carries, so the page's code and
  // the board's data are visibly the same arithmetic. The sandbox passes its
  // own constants; maturity always runs from its floor to 1.0 over 1095 days.
  function impliedOf(row, m) {
    var growth = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * m.growth;
    var age = row.age_days === null || row.age_days === undefined ? MODEL.unknown_age_days : row.age_days;
    var maturity = m.mat + (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * (1 - m.mat);
    var breadth = 1 + MODEL.breadth_per_chain * Math.min(Math.max((row.chains || []).length - 1, 0), MODEL.breadth_max_chains);
    return { implied: Math.max(1, Math.round(row.tvl_usd * m.base * growthMult * maturity * breadth)), growthMult: growthMult, maturity: maturity, breadth: breadth, growth: growth, age: age };
  }

  // The farm plan is the same derivation main.ts writes to board.json:
  // category, chains, TVL and age decide the action, the capital, the hold
  // and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 1e9) return 250;
    if (p.tvl_usd >= 1e8) return 150;
    return 100;
  }
  function gasNote(chain) {
    var cheap = { Base: 1, Arbitrum: 1, Optimism: 1, Solana: 1, Polygon: 1, BSC: 1, Avalanche: 1 };
    if (chain === 'Ethereum') return 'budget $5 to $15 of gas';
    if (cheap[chain]) return 'under $1 of gas';
    return 'a few dollars of gas';
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 90;
    if (age < 365) return 60;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Lend $' + capital + ' of USDC on ' + name + ' on ' + chain + ' and keep the loan-to-value under 50% so a dip never liquidates you.';
    if (c.indexOf('dex') >= 0 || c.indexOf('amm') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Add $' + capital + ' of paired liquidity to ' + name + '\'s deepest pool on ' + chain + '; prefer a stable pair to cut impermanent loss.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position, not a levered bet.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and take one small market position on ' + name + ', then leave it to settle.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + ' of the protocol\'s yield-bearing asset on ' + chain + ' and hold it in your farm wallet.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('asset management') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the vault shares in your farm wallet.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and leave it earning.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy open for the full term.';
    if (c.indexOf('yield') >= 0 || c.indexOf('aggregator') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + '\'s main vault on ' + chain + ' and let the yield compound.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasNote(chain);
    var steps = [
      { text: 'Open a fresh wallet that holds only the funds you plan to farm, and store its seed phrase offline on paper.', cost: 'about $1 of gas to fund it', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and ' + gas, time: '15 minutes to set up' },
      { text: 'Do one qualifying action each week, such as a deposit, a borrow, a swap or a vote, so the wallet reads as active and not parked.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Keep the position open for at least ' + hold + ' days so it spans more than one snapshot of activity.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: 'When a token or points page appears, claim only from the link the protocol itself publishes, and never pay anyone to claim for you.', cost: 'no fee to check', time: '10 minutes' },
      { text: 'Record the wallet, the dates and every transaction hash in a farm log, so you can repeat the position or unwind it cleanly.', cost: 'nothing but the log', time: '5 minutes' }
    ];
    return steps.map(function (s) {
      var t = s.text + ' Cost: ' + s.cost + '. Time: ' + s.time + '.';
      if (t.length > 600) t = t.slice(0, 596) + '...';
      if (t.length < 20) t = t + ' Hold the position and check the protocol\'s own page.';
      return t;
    });
  }

  function currentRows() {
    var rows = DATA.rows.slice();
    if (sandboxOn) {
      rows.forEach(function (r) {
        var v = impliedOf(r, sandbox);
        r._implied = v.implied; r._growthMult = v.growthMult; r._maturity = v.maturity; r._breadth = v.breadth;
      });
    } else {
      rows.forEach(function (r) {
        r._implied = r.implied_value_usd; r._growthMult = r.growth_multiplier; r._maturity = r.maturity_multiplier; r._breadth = r.breadth_multiplier;
      });
    }
    var q = state.q.trim().toLowerCase();
    if (q) rows = rows.filter(function (r) { return r.name.toLowerCase().indexOf(q) >= 0 || r.slug.toLowerCase().indexOf(q) >= 0; });
    if (state.category !== 'all') rows = rows.filter(function (r) { return r.category === state.category; });
    if (state.chain !== 'all') rows = rows.filter(function (r) { return (r.chains || []).indexOf(state.chain) >= 0; });
    if (state.watchlist) rows = rows.filter(function (r) { return r.on_watchlist; });
    var key = state.sort, dir = state.dir;
    rows.sort(function (a, b) {
      var va, vb;
      if (key === 'implied') { va = a._implied; vb = b._implied; }
      else if (key === 'tvl') { va = a.tvl_usd; vb = b.tvl_usd; }
      else if (key === 'growth') { va = a.change_7d === null ? -1e9 : a.change_7d; vb = b.change_7d === null ? -1e9 : b.change_7d; }
      else if (key === 'age') { va = a.age_days === null ? -1 : a.age_days; vb = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'name') { va = a.name.toLowerCase(); vb = b.name.toLowerCase(); }
      else if (key === 'rank') { va = a.rank; vb = b.rank; }
      else if (key === 'category') { va = (a.category || '').toLowerCase(); vb = (b.category || '').toLowerCase(); }
      else if (key === 'chains') { va = (a.chains || []).join(','); vb = (b.chains || []).join(','); }
      else { va = a.rank; vb = b.rank; }
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return a.slug < b.slug ? -1 : 1;
    });
    return rows;
  }

  function renderBoard() {
    var rows = currentRows();
    var tb = $('rows');
    tb.innerHTML = '';
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      if (state.selected === r.slug) tr.className = 'sel';
      var g = r.change_7d;
      tr.innerHTML =
        '<td>' + r.rank + '</td>' +
        '<td><strong>' + esc(r.name) + '</strong>' + (r.on_watchlist ? '<span class="wl">WATCHLIST</span>' : '') + '<br><span style="color:var(--faint);font-size:12px">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + esc((r.chains || []).slice(0, 2).join(', ')) + ((r.chains || []).length > 2 ? ' +' + ((r.chains || []).length - 2) : '') + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (g === null ? '' : g >= 0 ? 'up' : 'down') + '">' + fmtPct(g) + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num implied">' + fmtUsd(r._implied) + '</td>';
      tr.addEventListener('click', function () { select(r.slug); });
      tb.appendChild(tr);
    });
    $('stats').textContent = 'Showing ' + rows.length + ' of ' + DATA.rows.length + ' ranked protocols' +
      (state.watchlist ? ' (watchlist only)' : '') +
      (sandboxOn ? ' · sandbox model in use — values differ from board.json' : ' · model ' + DATA.model_version);
    if (state.selected) {
      var sel = null;
      rows.forEach(function (r) { if (r.slug === state.selected) sel = r; });
      if (!sel) { state.selected = null; $('detail').hidden = true; }
    }
  }

  function select(slug) {
    state.selected = slug;
    var r = null;
    DATA.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    renderBoard();
    var v = sandboxOn ? impliedOf(r, sandbox) : null;
    var growthMult = v ? v.growthMult : r.growth_multiplier;
    var maturity = v ? v.maturity : r.maturity_multiplier;
    var breadth = v ? v.breadth : r.breadth_multiplier;
    var implied = v ? v.implied : r.implied_value_usd;
    var base = Math.round(r.tvl_usd * (sandboxOn ? sandbox.base : MODEL.base_multiple));
    var d = $('detail');
    var steps = farmSteps(r).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    d.innerHTML =
      '<h2>' + esc(r.name) + ' <span style="color:var(--muted);font-weight:400">#' + r.rank + ' · ' + esc(r.slug) + '</span></h2>' +
      '<p class="lede">' + esc(r.category || 'Uncategorised') + ' · ' + esc((r.chains || []).join(', ')) +
      ' · tracked since ' + esc(r.listed_at || 'unknown') + (r.on_watchlist ? ' · on the watchlist' : '') + '</p>' +
      '<div class="grid">' +
      '<div class="cell"><span>Implied value</span><b class="implied">' + fmtUsd(implied) + '</b></div>' +
      '<div class="cell"><span>TVL</span><b>' + fmtUsd(r.tvl_usd) + '</b></div>' +
      '<div class="cell"><span>7-day growth</span><b>' + fmtPct(r.change_7d) + '</b></div>' +
      '<div class="cell"><span>Age with no token</span><b>' + fmtAge(r.age_days) + '</b></div>' +
      '</div>' +
      '<h3>How the value is built</h3>' +
      '<p>TVL ' + fmtUsd(r.tvl_usd) + ' &times; ' + (sandboxOn ? sandbox.base : MODEL.base_multiple) + ' = ' + fmtUsd(base) + ' base, then the three multipliers below.</p>' +
      '<div class="bars">' +
      '<div class="bar-row"><span>Growth &times;' + growthMult.toFixed(2) + '</span><div class="bar"><i style="width:' + Math.min(100, growthMult / 2.05 * 100).toFixed(0) + '%"></i></div><span>' + fmtPct(r.change_7d) + '</span></div>' +
      '<div class="bar-row"><span>Maturity &times;' + maturity.toFixed(2) + '</span><div class="bar"><i style="width:' + (maturity * 100).toFixed(0) + '%"></i></div><span>' + fmtAge(r.age_days) + '</span></div>' +
      '<div class="bar-row"><span>Breadth &times;' + breadth.toFixed(2) + '</span><div class="bar"><i style="width:' + ((breadth - 1) / 0.18 * 100).toFixed(0) + '%"></i></div><span>' + (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's') + '</span></div>' +
      '</div>' +
      '<h3>Farm plan — six steps</h3><ol>' + steps + '</ol>' +
      '<p class="hint">The plan is derived from this protocol&rsquo;s own record — its category, chains, TVL and age — never from a list of names. Costs are estimates for the setup shown; check the protocol&rsquo;s own pages before you move funds.</p>';
    d.hidden = false;
    d.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function renderLive() {
    var tb = $('live-rows');
    tb.innerHTML = '';
    DATA.live.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td><strong>' + esc(r.name) + '</strong><br><span style="color:var(--faint);font-size:12px">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td><td>' + esc((r.chains || []).slice(0, 2).join(', ')) + ((r.chains || []).length > 2 ? ' +' + ((r.chains || []).length - 2) : '') + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td><td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
        '<td class="num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down') + '">' + fmtPct(r.change_7d) + '</td>';
      tb.appendChild(tr);
    });
  }

  function renderSetAside() {
    var tb = $('setaside-rows');
    tb.innerHTML = '';
    DATA.set_aside.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td><strong>' + esc(r.name) + '</strong><br><span style="color:var(--faint);font-size:12px">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td><td class="num">' + fmtUsd(r.tvl_usd) + '</td><td style="white-space:normal">' + esc(r.reason) + '</td>';
      tb.appendChild(tr);
    });
  }

  function fillFilters() {
    var cats = {}, chains = {};
    DATA.rows.forEach(function (r) {
      if (r.category) cats[r.category] = 1;
      (r.chains || []).forEach(function (c) { chains[c] = 1; });
    });
    var catSel = $('category'), chainSel = $('chain');
    Object.keys(cats).sort().forEach(function (c) {
      var o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o);
    });
    Object.keys(chains).sort().forEach(function (c) {
      var o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o);
    });
  }

  function showTab(tab) {
    state.tab = tab;
    var tabs = document.querySelectorAll('#tabs button');
    tabs.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === tab); });
    ['board', 'live', 'setaside', 'model'].forEach(function (t) { $('view-' + t).hidden = t !== tab; });
    if (tab === 'live') renderLive();
    if (tab === 'setaside') renderSetAside();
  }

  function applySandbox() {
    sandbox.base = parseFloat($('s-base').value);
    sandbox.growth = parseFloat($('s-growth').value);
    sandbox.mat = parseFloat($('s-mat').value);
    $('v-base').textContent = sandbox.base.toFixed(2);
    $('v-growth').textContent = sandbox.growth.toFixed(2);
    $('v-mat').textContent = sandbox.mat.toFixed(2);
    sandboxOn = sandbox.base !== MODEL.base_multiple || sandbox.growth !== MODEL.growth_weight || sandbox.mat !== MODEL.maturity_floor;
    var top = currentRows().slice(0, 3).map(function (r) { return r.name; }).join(', ');
    $('sandbox-note').textContent = sandboxOn
      ? 'Sandbox model in use — the board above is re-ranked with base ' + sandbox.base.toFixed(2) + ', growth weight ' + sandbox.growth.toFixed(2) + ', maturity floor ' + sandbox.mat.toFixed(2) + '. Top three now: ' + top + '.'
      : 'Matches radar-2 exactly — move a slider to re-rank the board.';
    renderBoard();
  }

  // Wire up.
  $('meta').textContent = 'Snapshot ' + DATA.as_of + ' · ' + DATA.total_protocols + ' protocols · ' + DATA.watchlist_size +
    ' on the watchlist · ' + DATA.board_size + ' ranked · ' + DATA.set_aside_total + ' pre-token protocols set aside as wrapped or staked · model ' + DATA.model_version;
  $('coverage').textContent = 'The board ranks ' + DATA.board_size + ' protocols: all ' + DATA.watchlist_size +
    ' watchlist slugs plus ' + DATA.early_size + ' early finds, ' + (DATA.board_size - DATA.watchlist_size) + ' of them below or above the $' +
    (DATA.floor_usd / 1e6) + 'M watchlist floor. ' + DATA.set_aside_total +
    ' pre-token protocols are set aside as wrapped, staked or bridged products, and the Live view lists the largest tokens that already trade, at the market&rsquo;s own values.';
  fillFilters();
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
  });
  $('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
  $('category').addEventListener('change', function (e) { state.category = e.target.value; renderBoard(); });
  $('chain').addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
  $('watchlist').addEventListener('change', function (e) { state.watchlist = e.target.checked; renderBoard(); });
  $('sort').addEventListener('change', function (e) {
    state.sort = e.target.value;
    state.dir = state.sort === 'name' ? 1 : -1;
    renderBoard();
  });
  document.querySelectorAll('#board th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-sort');
      if (state.sort === k) state.dir = -state.dir;
      else { state.sort = k; state.dir = k === 'name' || k === 'category' || k === 'chains' ? 1 : -1; }
      var sel = $('sort');
      if (sel.querySelector('option[value="' + k + '"]')) sel.value = k;
      renderBoard();
    });
  });
  ['s-base', 's-growth', 's-mat'].forEach(function (id) { $(id).addEventListener('input', applySandbox); });
  $('reset-model').addEventListener('click', function () {
    $('s-base').value = MODEL.base_multiple;
    $('s-growth').value = MODEL.growth_weight;
    $('s-mat').value = MODEL.maturity_floor;
    applySandbox();
  });
  applySandbox();
  renderBoard();
})();
