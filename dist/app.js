import {categories, generateOrders, group, summarize, parseCsv, evaluate} from './analytics.js';
import {mountVision, mountAvatar} from './media.js';

const root = document.querySelector('#project');
const links = [...document.querySelectorAll('#projects a')];
const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
const number = new Intl.NumberFormat('en-US');
const percent = new Intl.NumberFormat('en-US', {style: 'percent', maximumFractionDigits: 1});
const money = cents => usd.format(cents / 100);
const share = value => value === null ? '—' : percent.format(value);
const orders = generateOrders();
const sample = [
  {reference: 'A primary key uniquely identifies each row.', baseline: 'Primary keys improve indexing.', tuned: 'A primary key uniquely identifies each row.'},
  {reference: 'Group records with the same values to summarize them.', baseline: 'Group records by date.', tuned: 'Group records with the same values to aggregate them.'},
  {reference: 'Use a left join to keep every row from the left table.', baseline: 'Use a join.', tuned: 'Use a left join to keep every row from the left table.'},
  {reference: 'Precision is the fraction of positive predictions that are correct.', baseline: 'Precision measures correct predictions.', tuned: 'Precision is the fraction of positive predictions that are correct.'},
];

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function headline(title, description) {
  const header = element('header', undefined, 'hero');
  header.append(element('h1', title), element('p', description));
  root.append(header);
}

function stats(target, entries) {
  target.replaceChildren(...entries.map(([label, value]) => {
    const card = element('div', undefined, 'stat');
    card.append(element('span', label), element('strong', value));
    return card;
  }));
}

function table(target, columns, rows) {
  const view = element('table');
  const header = view.createTHead().insertRow();
  for (const label of columns) {
    const cell = element('th', label);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = view.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.append(element('td', value));
  }
  target.replaceChildren(view);
}

function bars(target, rows) {
  const extent = Math.max(1, ...rows.map(row => Math.abs(row.profit)));
  const negative = rows.some(row => row.profit < 0);
  const start = negative ? 50 : 0;
  target.replaceChildren(...rows.map(({label, profit}) => {
    const row = element('div', undefined, 'bar-row');
    const track = element('span', undefined, 'track');
    track.setAttribute('aria-hidden', 'true');
    const fill = element('i', undefined, profit < 0 ? 'negative' : undefined);
    const width = Math.abs(profit) / extent * (negative ? 50 : 100);
    fill.style.left = (profit < 0 ? start - width : start) + '%';
    fill.style.width = width + '%';
    track.append(fill);
    row.append(element('span', label), track, element('output', money(profit)));
    return row;
  }));
}

function download(orders) {
  const fields = Object.keys(orders[0] ?? {id: 0, date: '', region: '', category: '', product: '', discount: 0, quantity: 0, sales: 0, profit: 0});
  const csv = [fields.join(','), ...orders.map(order => fields.map(key => order[key]).join(','))].join('\r\n');
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv'}));
  link.href = url;
  link.download = 'retail-orders.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function retail() {
  headline('Retail sales & profitability', 'Explore 10,000 synthetic orders. Filter to compare product groups, seasonality and the relationship between discount and margin.');
  root.insertAdjacentHTML('beforeend', `
    <section class="panel filters" aria-label="Retail filters">
      <label>Year<select id="year"><option value="">All years</option><option>2024</option><option>2025</option></select></label>
      <label>Region<select id="region"><option value="">All regions</option><option>Central</option><option>East</option><option>South</option><option>West</option></select></label>
      <label>Category<select id="category"><option value="">All categories</option><option>Furniture</option><option>Office</option><option>Technology</option></select></label>
      <label>Product<select id="product"><option value="">All products</option></select></label>
      <button id="export" class="secondary" type="button">Export filtered CSV</button>
    </section>
    <section class="stats" id="stats" aria-label="Key performance indicators" aria-live="polite"></section>
    <div class="columns">
      <section class="panel"><h2>Profit by quarter</h2><div id="quarters"></div></section>
      <section class="panel"><h2>Discount and margin</h2><div class="scroller" id="discounts"></div></section>
    </div>
    <section class="panel"><h2>Product performance</h2><div class="scroller" id="products"></div></section>
    <p class="note">Margin is total profit divided by net sales. The export stores sales and profit in USD cents.</p>
  `);
  const year = root.querySelector('#year');
  const region = root.querySelector('#region');
  const category = root.querySelector('#category');
  const product = root.querySelector('#product');
  let selected = orders;

  function render() {
    selected = orders.filter(order =>
      (!year.value || order.date.startsWith(year.value)) &&
      (!region.value || order.region === region.value) &&
      (!category.value || order.category === category.value) &&
      (!product.value || order.product === product.value));
    const total = summarize(selected);
    stats(root.querySelector('#stats'), [
      ['Net sales', money(total.sales)], ['Profit', money(total.profit)],
      ['Profit margin', share(total.margin)], ['Orders', number.format(total.orders)],
    ]);
    const quarters = group(selected, order => order.date.slice(0, 4) + ' Q' + Math.ceil(Number(order.date.slice(5, 7)) / 3))
      .sort((a, b) => a.label.localeCompare(b.label));
    bars(root.querySelector('#quarters'), quarters);
    const discounts = group(selected, order => order.discount).sort((a, b) => a.label - b.label);
    table(root.querySelector('#discounts'), ['Discount', 'Orders', 'Profit margin'],
      discounts.map(row => [share(row.label), number.format(row.orders), share(row.margin)]));
    const products = group(selected, order => order.product).sort((a, b) => b.profit - a.profit);
    table(root.querySelector('#products'), ['Product', 'Net sales', 'Profit', 'Margin', 'Orders'],
      products.map(row => [row.label, money(row.sales), money(row.profit), share(row.margin), number.format(row.orders)]));
  }

  function productOptions() {
    const names = category.value ? categories[category.value] : Object.values(categories).flat();
    product.replaceChildren(new Option('All products', ''), ...[...names].sort().map(name => new Option(name, name)));
  }

  category.addEventListener('change', productOptions);
  for (const filter of [year, region, category, product]) filter.addEventListener('change', render);
  root.querySelector('#export').addEventListener('click', () => download(selected));
  productOptions();
  render();
}

function finetuning() {
  headline('LLM fine-tuning evaluation', 'Compare baseline and adapted model responses against the same references. The example responses are illustrative. Load your own predictions to measure an actual run.');
  root.insertAdjacentHTML('beforeend', `
    <section class="panel filters" aria-label="Evaluation data">
      <label>Predictions CSV<input id="predictions" type="file" accept=".csv,text/csv"></label>
      <button id="sample" class="secondary" type="button">Load example</button>
    </section>
    <p id="evaluation-status" class="note status" role="status"></p>
    <section id="eval-stats" class="stats" aria-label="Evaluation scores" aria-live="polite"></section>
    <section class="panel"><h2>Prediction comparison</h2><div id="examples" class="scroller"></div></section>
    <p class="note">CSV columns <code>reference,baseline,tuned</code>. The dashboard averages case-insensitive, token-based exact match and ROUGE-L F1 across rows.</p>
  `);
  const input = root.querySelector('#predictions');
  const status = root.querySelector('#evaluation-status');

  function render(rows, name) {
    const scored = evaluate(rows);
    const average = (model, metric) => scored.reduce((sum, row) => sum + row[model][metric], 0) / scored.length;
    status.textContent = name + ' · ' + number.format(rows.length) + ' comparisons';
    stats(root.querySelector('#eval-stats'), [
      ['Baseline exact match', share(average('before', 'exact'))], ['Adapted exact match', share(average('after', 'exact'))],
      ['Baseline ROUGE-L', share(average('before', 'rougeL'))], ['Adapted ROUGE-L', share(average('after', 'rougeL'))],
    ]);
    table(root.querySelector('#examples'), ['Reference', 'Baseline answer', 'Adapted answer', 'ROUGE-L change'],
      scored.slice(0, 100).map(row => [row.reference, row.baseline, row.tuned,
        share(row.before.rougeL) + ' to ' + share(row.after.rougeL)]));
    if (scored.length > 100) status.textContent += ' · Showing the first 100';
  }

  function useSample() {
    input.value = '';
    render(sample, 'Illustrative predictions');
  }

  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      if (file.size > 400000) throw new Error('Choose a CSV up to 400 KB.');
      const rows = parseCsv(await file.text());
      if (!root.contains(input) || input.files[0] !== file) return;
      if (rows.length > 1000 || rows.some(row => Object.values(row).some(cell => cell.length > 1600))) {
        throw new Error('Use up to 1,000 rows and 1,600 characters per field.');
      }
      render(rows, file.name);
    } catch (error) {
      if (root.contains(input) && input.files[0] === file) status.textContent = error.message;
    }
  });
  root.querySelector('#sample').addEventListener('click', useSample);
  useSample();
}

let cleanup;
const projects = {
  retail,
  finetuning,
  vision() {
    headline('Pothole detection & segmentation', 'Inspect low-brightness regions in a road image and adjust the mask threshold. This browser demo uses a pixel heuristic. The repository includes separate YOLO and U-Net code for trained models.');
    return mountVision(root);
  },
  avatar() {
    headline('Digital You', 'Type a line or choose a sample to animate a fictional avatar. Speech uses a voice installed in your browser, with an approximate mouth animation.');
    return mountAvatar(root);
  },
};

function navigate() {
  const requested = location.hash.slice(1);
  const key = Object.hasOwn(projects, requested) ? requested : 'retail';
  cleanup?.();
  for (const link of links) {
    if (link.hash === '#' + key) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  root.replaceChildren();
  cleanup = projects[key]();
}
window.addEventListener('hashchange', navigate);
navigate();
