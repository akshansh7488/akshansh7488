export const categories = {
  Furniture: ['Chairs', 'Desks', 'Shelving', 'Tables'],
  Office: ['Binders', 'Paper', 'Storage', 'Supplies'],
  Technology: ['Accessories', 'Monitors', 'Phones', 'Printers'],
};

export function generateOrders(size = 10000) {
  let seed = 240826;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = list => list[Math.floor(random() * list.length)];
  return Array.from({length: size}, (_, index) => {
    const category = pick(Object.keys(categories));
    const product = pick(categories[category]);
    const region = pick(['Central', 'East', 'South', 'West']);
    const month = Math.floor(random() * 24);
    const date = new Date(Date.UTC(2024, month, 1 + Math.floor(random() * 28))).toISOString().slice(0, 10);
    const discount = pick([0, 0, .05, .10, .15, .20, .30, .40]);
    const quantity = 1 + Math.floor(random() * 5);
    const base = {Furniture: 190, Office: 42, Technology: 160}[category];
    const listed = Math.round(base * quantity * (.55 + random()) * 100);
    const sales = Math.round(listed * (1 - discount));
    const costs = {Furniture: .75, Office: .56, Technology: .67}[category];
    const profit = sales - Math.round(listed * (costs + .18 * random()));
    return {id: index + 1, date, region, category, product, discount, quantity, sales, profit};
  });
}

export function summarize(orders) {
  const result = orders.reduce((total, order) => {
    total.sales += order.sales;
    total.profit += order.profit;
    return total;
  }, {sales: 0, profit: 0});
  return {...result, orders: orders.length, margin: result.sales ? result.profit / result.sales : null};
}

export function group(orders, key) {
  const groups = new Map();
  for (const order of orders) {
    const label = key(order);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(order);
  }
  return [...groups].map(([label, rows]) => ({label, ...summarize(rows)}));
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === ',' || char === '\n') {
      row.push(cell);
      cell = '';
      if (char === '\n') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else cell += char;
  }
  if (quoted) throw new Error('The CSV contains an unclosed quote.');
  row.push(cell);
  if (row.some(Boolean)) rows.push(row);
  const header = rows.shift()?.map(value => value.trim().toLowerCase()) ?? [];
  const fields = ['reference', 'baseline', 'tuned'];
  if (fields.some(field => !header.includes(field))) throw new Error('Use the columns reference, baseline, and tuned.');
  if (!rows.length) throw new Error('Add at least one evaluation row.');
  return rows.map((values, index) => {
    if (values.length !== header.length) throw new Error('Check the column count on data row ' + (index + 1) + '.');
    const entry = Object.fromEntries(fields.map(field => [field, values[header.indexOf(field)].trim()]));
    if (!entry.reference) throw new Error('Add a reference on data row ' + (index + 1) + '.');
    return entry;
  });
}

function tokenize(text) {
  return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [];
}

export function score(reference, prediction) {
  const target = tokenize(reference);
  const answer = tokenize(prediction);
  if (!target.length || !answer.length) return {exact: 0, rougeL: 0};
  const lengths = new Uint32Array(answer.length + 1);
  for (const token of target) {
    let previous = 0;
    for (let index = 0; index < answer.length; index++) {
      const saved = lengths[index + 1];
      lengths[index + 1] = token === answer[index] ? previous + 1 : Math.max(saved, lengths[index]);
      previous = saved;
    }
  }
  return {
    exact: Number(target.length === answer.length && target.every((token, index) => token === answer[index])),
    rougeL: (2 * lengths[answer.length]) / (target.length + answer.length),
  };
}

export function evaluate(rows) {
  return rows.map(row => ({
    ...row,
    before: score(row.reference, row.baseline),
    after: score(row.reference, row.tuned),
  }));
}
