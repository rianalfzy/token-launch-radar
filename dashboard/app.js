// Token Launch Radar dashboard. Static and offline: every figure comes from
// data.js, which main.ts writes from the same board as board.json, so the page,
// the screenshots, and the submitted board always agree.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var root = document.getElementById('board');
  var state = {
    q: '', category: 'all', chain: 'all', segment: 'all',
    sort: 'implied', tab: 'pre-token', selected: null
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtUsd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }
  function pctClass(n) { return n === null || n === undefined ? '' : n >= 0 ? 'pos' : 'neg'; }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    hash.split('&').forEach(function (pair) {
      var parts = pair.split('=');
      if (parts.length < 2) return;
      var key = decodeURIComponent(parts[0]);
      var value = decodeURIComponent(parts.slice(1).join('='));
      if (key === 'q') state.q = value;
      if (key === 'cat') state.category = value;
      if (key === 'chain') state.chain = value;
      if (key === 'segment') state.segment = value;
      if (key === 'sort') state.sort = value;
      if (key === 'tab') state.tab = value;
      if (key === 'detail') state.selected = value;
    });
  }
  function writeHash() {
    var parts = [];
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.category !== 'all') parts.push('cat=' + encodeURIComponent(state.category));
    if (state.chain !== 'all') parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.segment !== 'all') parts.push('segment=' + encodeURIComponent(state.segment));
    if (state.sort !== 'implied') parts.push('sort=' + encodeURIComponent(state.sort));
    if (state.tab !== 'pre-token') parts.push('tab=' + encodeURIComponent(state.tab));
    if (state.selected) parts.push('detail=' + encodeURIComponent(state.selected));
    var next = parts.length ? '#' + parts.join('&') : '#board';
    if (window.location.hash !== next) history.replaceState(null, '', next);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.segment !== 'all' && r.segment !== state.segment) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = (r.name + ' ' + (r.category || '') + ' ' + r.chains.join(' ') + ' ' + r.slug).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      if (key === 'opportunity') return b.opportunity_score - a.opportunity_score || a.rank - b.rank;
      if (key === 'confidence') return b.confidence - a.confidence || a.rank - b.rank;
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (key === 'growth') return (b.change_7d || -999) - (a.change_7d || -999);
      if (key === 'name') return a.name.localeCompare(b.name);
      return a.rank - b.rank;
    });
  }

  function headerHtml() {
    return '<div class="topbar">' +
      '<div class="brand"><span class="radar-dot"></span> Token Launch Radar</div>' +
      '<div class="snapshot-meta">Snapshot <b>' + esc(DATA.as_of) + '</b> &middot; DefiLlama protocol index &middot; model <b>' +
      esc(DATA.model_version) + '</b></div></div>';
  }

  function heroHtml() {
    var s = DATA.stats;
    return '<section class="hero"><div>' +
      '<p class="eyebrow">Pre-token protocols, ranked before the launch</p>' +
      '<h1>' + s.watchlist + ' watchlist protocols, <span class="accent">ranked by implied value</span></h1>' +
      '<p class="lede">Every protocol the snapshot records with no token and that is not a wrapped, staked, or bridged ' +
      'product of one that trades. The watchlist is the floor, never the ceiling: <b>' + s.early + ' early protocols</b> ' +
      'below the ' + fmtUsd(DATA.floor_usd) + ' floor are ranked too. Implied value is calibrated from live peers in the ' +
      'same snapshot. It is a model, not a promise.</p></div>' +
      '<div class="facts">' +
      '<div class="fact"><span>Watchlist covered</span><b>' + s.watchlist + ' / ' + s.watchlist + '</b></div>' +
      '<div class="fact"><span>Pre-token rows ranked</span><b>' + s.board + '</b></div>' +
      '<div class="fact"><span>Early rows below the floor</span><b>' + s.early + '</b></div>' +
      '<div class="fact"><span>Total implied value</span><b>' + fmtUsd(s.total_implied_usd) + '</b></div>' +
      '<div class="fact"><span>Median implied value</span><b>' + fmtUsd(s.median_implied_usd) + '</b></div>' +
      '<div class="fact"><span>Live-token protocols set aside</span><b>' + s.live + '</b></div>' +
      '</div></section>';
  }

  function spotlightHtml() {
    var top = DATA.rows.slice(0, 3);
    return '<section class="spotlight" aria-label="Top three by implied value">' + top.map(function (r) {
      return '<button type="button" class="spot" data-detail="' + esc(r.slug) + '">' +
        '<span class="rankline"><span>Rank #' + r.rank + '</span><span>Opportunity ' + r.opportunity_score + '</span></span>' +
        '<h3>' + esc(r.name) + '</h3>' +
        '<div class="meta">' + esc(r.category || 'Other') + ' on ' + esc(r.chains.slice(0, 3).join(', ')) + '</div>' +
        '<div class="value">' + fmtUsd(r.implied_value_usd) + '</div>' +
        '<div class="range">Scenario ' + fmtUsd(r.scenario_bear_usd) + ' to ' + fmtUsd(r.scenario_bull_usd) +
        ' &middot; confidence ' + r.confidence + '/100</div></button>';
    }).join('') + '</section>';
  }

  function optionsHtml(values, current, allLabel) {
    return '<option value="all"' + (current === 'all' ? ' selected' : '') + '>' + esc(allLabel) + '</option>' +
      values.map(function (v) {
        return '<option value="' + esc(v) + '"' + (current === v ? ' selected' : '') + '>' + esc(v) + '</option>';
      }).join('');
  }

  function controlsHtml(shown) {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set([].concat.apply([], DATA.rows.map(function (r) { return r.chains; })))).sort();
    var sorts = [
      ['implied', 'Implied value'], ['opportunity', 'Opportunity score'],
      ['confidence', 'Confidence'], ['tvl', 'TVL'], ['growth', '7d growth'], ['name', 'Name']
    ];
    return '<section class="controls" aria-label="Board controls">' +
      '<div class="field"><label for="q">Search</label>' +
      '<input id="q" type="search" placeholder="Name, category, chain, or slug" value="' + esc(state.q) + '"></div>' +
      '<div class="field"><label for="segment">Segment</label><select id="segment">' +
      [['all', 'Watchlist + early'], ['watchlist', 'Watchlist only'], ['early', 'Early only']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.segment === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label for="cat">Category</label><select id="cat">' +
      optionsHtml(categories, state.category, 'All categories') + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain">' +
      optionsHtml(chains, state.chain, 'All chains') + '</select></div>' +
      '<div class="field"><label for="sort">Sort by</label><select id="sort">' +
      sorts.map(function (o) {
        return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label>Token status</label><div class="tabs" role="group" aria-label="Token status">' +
      '<button type="button" data-tab="pre-token" aria-pressed="' + (state.tab === 'pre-token') + '">Pre-token</button>' +
      '<button type="button" data-tab="live" aria-pressed="' + (state.tab === 'live') + '">Live token</button>' +
      '</div></div>' +
      '<span class="count">' + (state.tab === 'live' ? DATA.live.length + ' live-token protocols' : shown + ' rows shown') + '</span>' +
      '</section>';
  }

  function boardHtml() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return '<div class="table-wrap"><div class="empty"><h2>No protocol matches that filter</h2>' +
        '<p>Try a wider category, chain, or segment.</p>' +
        '<button type="button" class="button primary" id="clear">Clear filters</button></div></div>';
    }
    var maxLog = Math.log10(DATA.rows[0].implied_value_usd);
    var minLog = Math.log10(Math.max(1, DATA.rows[DATA.rows.length - 1].implied_value_usd));
    var body = list.map(function (r) {
      var width = Math.round(6 + 94 * (Math.log10(r.implied_value_usd) - minLog) / Math.max(0.001, maxLog - minLog));
      return '<tr tabindex="0" data-detail="' + esc(r.slug) + '" aria-label="Open ' + esc(r.name) + ' details">' +
        '<td class="rank num">' + r.rank + '</td>' +
        '<td><span class="proto">' + esc(r.name) + '</span>' +
        '<span class="badge ' + (r.segment === 'watchlist' ? 'watch' : 'early') + '">' + r.segment + '</span>' +
        '<div class="proto-meta">' + esc(r.category || 'Other') + ' on ' + esc(r.chains.slice(0, 4).join(', ')) + '</div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + pctClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td class="value-cell"><span class="value-num num">' + fmtUsd(r.implied_value_usd) + '</span>' +
        '<div class="bar"><i style="width:' + width + '%"></i></div>' +
        '<div class="range-text">' + fmtUsd(r.scenario_bear_usd) + ' bear &middot; ' + fmtUsd(r.scenario_bull_usd) + ' bull</div></td>' +
        '<td><span class="pill cool">' + r.confidence + '</span></td>' +
        '<td><span class="pill ' + (r.opportunity_score >= 75 ? 'hot' : '') + '">' + r.opportunity_score + '</span></td>' +
        '</tr>';
    }).join('');
    return '<div class="table-wrap"><table>' +
      '<caption>Pre-token protocols ranked by implied value. Select any row for its model breakdown and farm plan. ' +
      'Confidence and opportunity are separate from value, so size never masquerades as quality.</caption>' +
      '<thead><tr><th>Rank</th><th>Protocol</th><th>TVL</th><th>7d</th><th>Age</th>' +
      '<th>Implied value</th><th>Confidence</th><th>Opportunity</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table></div>';
  }

  function liveHtml() {
    var body = DATA.live.map(function (r) {
      return '<tr><td class="num">live</td>' +
        '<td><span class="proto">' + esc(r.name) + '</span><div class="proto-meta">' +
        esc(r.category || 'Other') + ' on ' + esc(r.chains.slice(0, 4).join(', ')) + '</div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + pctClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
        '<td class="num">' + r.mcap_tvl_ratio.toFixed(3) + 'x</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table>' +
      '<caption>Live-token protocols are set aside from the ranking. Their market caps are facts, and their ' +
      'market-cap / TVL ratios calibrate the pre-token model by category.</caption>' +
      '<thead><tr><th>Status</th><th>Protocol</th><th>TVL</th><th>7d</th><th>Market cap</th><th>Mcap / TVL</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table></div>';
  }

  function modelHtml() {
    var bench = DATA.benchmarks.slice(0, 10).map(function (b) {
      return '<tr><td>' + esc(b.category) + '</td><td class="num">' + b.live_peers + '</td>' +
        '<td class="num">' + (b.peer_median_ratio === null ? 'none' : b.peer_median_ratio.toFixed(3) + 'x') + '</td>' +
        '<td class="num"><b>' + b.multiple.toFixed(3) + 'x</b></td></tr>';
    }).join('');
    return '<section class="panel" aria-label="Value model">' +
      '<h2>The value model, stated plainly</h2>' +
      '<p class="sub">One function scores every protocol from the snapshot figures. No name is special-cased and no row is hand-picked. ' +
      'The global live-peer median is <b>' + DATA.global_median_ratio.toFixed(3) + 'x</b> market cap per dollar of TVL.</p>' +
      '<div class="formula">implied = ' + esc(DATA.formula) + '</div>' +
      '<div class="model-grid">' +
      '<div class="model-card"><h3>Category multiple</h3><p>Median market-cap / TVL of live peers in the same category, ' +
      'shrunk toward the global median when peers are few, then clamped to 0.035x-0.800x.</p></div>' +
      '<div class="model-card"><h3>Growth factor</h3><p>Seven-day TVL change clamped to -40%..+70% and dampened, ' +
      'so one hot week cannot manufacture a valuation.</p></div>' +
      '<div class="model-card"><h3>Maturity factor</h3><p>Time tracked with no token recorded, rising from 0.74 toward 1.00. ' +
      'An unknown listing date uses 0.88 and lowers confidence.</p></div>' +
      '<div class="model-card"><h3>Confidence &amp; opportunity</h3><p>Confidence reflects size, age, chain breadth, peer depth, ' +
      'and volatility. Opportunity blends value percentile, confidence, growth, and early-segment headroom.</p></div>' +
      '</div>' +
      '<div class="table-wrap bench"><table><caption>Category benchmarks used by this board, strongest multiple first.</caption>' +
      '<thead><tr><th>Category</th><th>Live peers</th><th>Peer median</th><th>Multiple used</th></tr></thead>' +
      '<tbody>' + bench + '</tbody></table></div></section>';
  }

  function detailHtml(r) {
    var m = r.model;
    var steps = r.steps.map(function (s) {
      return '<li>' + esc(s.text) + '<br><span class="cost">Cost: ' + esc(s.cost) + '. Time: ' + esc(s.time) + '.</span></li>';
    }).join('');
    return '<div class="detail-inner">' +
      '<div class="detail-head"><div>' +
      '<p class="eyebrow">Rank #' + r.rank + ' &middot; ' + r.segment + ' &middot; records no token</p>' +
      '<h2 id="detail-title">' + esc(r.name) + '</h2>' +
      '<div class="sub">' + esc(r.category || 'Other') + ' on ' + esc(r.chains.join(', ')) +
      (r.listed_at ? ' &middot; tracked since ' + esc(r.listed_at) : ' &middot; listing date not recorded') + '</div></div>' +
      '<button type="button" class="button close" id="close-detail">Close</button></div>' +
      '<div class="detail-stats">' +
      '<div class="dstat"><span>Implied value</span><b>' + fmtUsd(r.implied_value_usd) + '</b></div>' +
      '<div class="dstat"><span>TVL</span><b>' + fmtUsd(r.tvl_usd) + '</b></div>' +
      '<div class="dstat"><span>Confidence</span><b>' + r.confidence + '/100</b></div>' +
      '<div class="dstat"><span>Opportunity</span><b>' + r.opportunity_score + '/100</b></div></div>' +
      '<section class="detail-section"><h3>How the estimate is built</h3><div class="breakdown">' +
      '<div><span>Category multiple</span><b>' + m.category_multiple.toFixed(3) + 'x</b></div>' +
      '<div><span>Live peers in category</span><b>' + m.live_peers + '</b></div>' +
      '<div><span>Peer median mcap / TVL</span><b>' + (m.peer_median_ratio === null ? 'none' : m.peer_median_ratio.toFixed(3) + 'x') + '</b></div>' +
      '<div><span>Growth factor (7d ' + fmtPct(r.change_7d) + ')</span><b>' + m.growth_factor.toFixed(3) + 'x</b></div>' +
      '<div><span>Maturity factor (age ' + fmtAge(r.age_days) + ')</span><b>' + m.maturity_factor.toFixed(3) + 'x</b></div>' +
      '<div><span>Chain-breadth factor (' + r.chains.length + ' chains)</span><b>' + m.breadth_factor.toFixed(3) + 'x</b></div>' +
      '<div><span>Bear scenario</span><b>' + fmtUsd(r.scenario_bear_usd) + '</b></div>' +
      '<div><span>Bull scenario</span><b>' + fmtUsd(r.scenario_bull_usd) + '</b></div>' +
      '</div><p class="sub">The snapshot records no token for this protocol; that is a record, not proof none exists. ' +
      'Treat the range, not the point estimate, as the claim.</p></section>' +
      '<section class="detail-section"><h3>Farm plan</h3><ol class="steps">' + steps + '</ol></section>' +
      '</div>';
  }

  var dialog = document.createElement('dialog');
  dialog.className = 'detail';
  dialog.setAttribute('aria-labelledby', 'detail-title');
  document.body.appendChild(dialog);
  dialog.addEventListener('close', function () {
    if (state.selected) { state.selected = null; writeHash(); }
  });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.innerHTML = detailHtml(row);
    var close = document.getElementById('close-detail');
    if (close) close.addEventListener('click', function () { dialog.close(); });
    if (!dialog.open) dialog.showModal();
  }

  function bind() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () {
      state.q = q.value; writeHash();
      var pos = q.selectionStart;
      render();
      var next = document.getElementById('q');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    [['segment', 'segment'], ['cat', 'category'], ['chain', 'chain'], ['sort', 'sort']].forEach(function (pair) {
      var node = document.getElementById(pair[0]);
      if (node) node.addEventListener('change', function () {
        state[pair[1]] = node.value; writeHash(); render();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (button) {
      button.addEventListener('click', function () {
        state.tab = button.getAttribute('data-tab'); writeHash(); render();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-detail]'), function (node) {
      node.addEventListener('click', function () { openDetail(node.getAttribute('data-detail')); });
      node.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault(); openDetail(node.getAttribute('data-detail'));
        }
      });
    });
    var clear = document.getElementById('clear');
    if (clear) clear.addEventListener('click', function () {
      state.q = ''; state.category = 'all'; state.chain = 'all'; state.segment = 'all';
      writeHash(); render();
    });
  }

  function render() {
    var shown = filteredRows().length;
    root.innerHTML =
      headerHtml() + heroHtml() + spotlightHtml() + controlsHtml(shown) +
      (state.tab === 'live' ? liveHtml() : boardHtml()) +
      modelHtml() +
      '<p class="footer">Source: ' + esc(DATA.source) + '. Board, dashboard, and screenshots are generated from the same ' +
      'snapshot by one program. Farming involves smart-contract, market, and eligibility risk; implied value is an estimate, ' +
      'never a guarantee that a token will launch or that farming will be rewarded.</p>';
    root.setAttribute('aria-busy', 'false');
    bind();
  }

  readHash();
  render();
  if (state.selected) openDetail(state.selected);
})();
