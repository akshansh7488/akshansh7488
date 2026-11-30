function demoRoad(ctx, width, height) {
  ctx.fillStyle = '#66686a';
  ctx.fillRect(0, 0, width, height);
  let seed = 19;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let count = 0; count < 18500; count++) {
    const shade = 82 + Math.floor(random() * 62);
    ctx.fillStyle = 'rgba(' + [shade, shade, shade, .7].join(',') + ')';
    ctx.fillRect(random() * width, random() * height, 1 + random() * 4, 1 + random() * 2);
  }
  ctx.strokeStyle = '#e0d5a3';
  ctx.lineWidth = 6;
  ctx.setLineDash([34, 24]);
  ctx.beginPath();
  ctx.moveTo(width * .21, height);
  ctx.lineTo(width * .44, 0);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const [x, y, rx, ry] of [[.61,.69,.12,.09], [.72,.29,.072,.053], [.41,.50,.035,.036]]) {
    ctx.beginPath();
    for (let point = 0; point < 34; point++) {
      const angle = point / 34 * Math.PI * 2;
      const jitter = .76 + random() * .34;
      const a = width * (x + Math.cos(angle) * rx * jitter);
      const b = height * (y + Math.sin(angle) * ry * jitter);
      if (point === 0) ctx.moveTo(a, b);
      else ctx.lineTo(a, b);
    }
    ctx.closePath();
    ctx.fillStyle = '#292a2a';
    ctx.strokeStyle = '#565455';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fill();
  }
}

export function darkRegions(data, width, height, threshold, minimum) {
  const count = width * height;
  const flags = new Uint8Array(count);
  for (let index = 0; index < count; index++) {
    const offset = index * 4;
    flags[index] = Number(.2126 * data[offset] + .7152 * data[offset + 1] + .0722 * data[offset + 2] < threshold);
  }
  const queue = new Uint32Array(count);
  const mask = new Uint8Array(count);
  const boxes = [];
  let covered = 0;
  for (let start = 0; start < count; start++) {
    if (!flags[start]) continue;
    queue[0] = start;
    flags[start] = 0;
    let end = 1;
    let left = width, right = 0, top = height, bottom = 0;
    function enqueue(next) {
      if (flags[next]) {
        flags[next] = 0;
        queue[end++] = next;
      }
    }
    for (let offset = 0; offset < end; offset++) {
      const index = queue[offset];
      const x = index % width;
      const y = Math.floor(index / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (x > 0) enqueue(index - 1);
      if (x + 1 < width) enqueue(index + 1);
      if (y > 0) enqueue(index - width);
      if (y + 1 < height) enqueue(index + width);
    }
    if (end < minimum) continue;
    for (let offset = 0; offset < end; offset++) mask[queue[offset]] = 1;
    boxes.push({left, right, top, bottom});
    covered += end;
  }
  return {mask, boxes, covered};
}

export function mountVision(root) {
  root.insertAdjacentHTML('beforeend', `
    <div class="columns">
      <section class="panel"><h2>Road image</h2>
        <div class="actions"><label>Upload an image<input type="file" accept="image/png,image/jpeg,image/webp" id="road-file"></label>
        <button type="button" class="secondary" id="road-demo">Use sample road</button></div>
        <canvas width="640" height="360" role="img" aria-label="Road image with a segmentation overlay" id="road"></canvas>
      </section>
      <section class="panel"><h2>Segmentation controls</h2>
        <label class="controls">Brightness threshold <output id="threshold-label"></output>
          <input id="threshold" type="range" min="15" max="155" value="65"></label>
        <label class="controls">Minimum region size <output id="area-label"></output>
          <input id="area" type="range" min="15" max="1500" value="180"></label>
        <p><label><span><input type="checkbox" id="overlay" checked> Show mask overlay</span></label></p>
        <p class="status" role="status" id="road-status"></p>
        <p class="note">Shadows and dark markings can be picked up by the heuristic. The sample road is generated in the browser.</p>
      </section>
    </div>
  `);
  const canvas = root.querySelector('#road');
  const context = canvas.getContext('2d', {willReadFrequently: true});
  const threshold = root.querySelector('#threshold');
  const area = root.querySelector('#area');
  const overlay = root.querySelector('#overlay');
  const status = root.querySelector('#road-status');
  const input = root.querySelector('#road-file');
  let original;
  let revision = 0;

  function render() {
    const {width, height, data} = original;
    canvas.width = width;
    canvas.height = height;
    const {mask, boxes, covered} = darkRegions(data, width, height, Number(threshold.value), Number(area.value));
    const preview = new ImageData(new Uint8ClampedArray(data), width, height);
    if (overlay.checked) {
      for (let index = 0; index < mask.length; index++) {
        if (!mask[index]) continue;
        const at = index * 4;
        preview.data[at] = (preview.data[at] + 255) / 2;
        preview.data[at + 1] = (preview.data[at + 1] + 135) / 2;
        preview.data[at + 2] = (preview.data[at + 2] + 78) / 2;
      }
    }
    context.putImageData(preview, 0, 0);
    if (overlay.checked) {
      context.strokeStyle = '#ffd3a6';
      context.lineWidth = 2;
      for (const box of boxes) context.strokeRect(box.left, box.top, box.right - box.left + 1, box.bottom - box.top + 1);
    }
    root.querySelector('#threshold-label').value = threshold.value + ' / 255';
    root.querySelector('#area-label').value = area.value + ' px';
    status.textContent = boxes.length + ' candidate regions · ' + (covered / (width * height) * 100).toFixed(1) + '% of image';
  }

  function useSample() {
    revision++;
    input.value = '';
    canvas.width = 640;
    canvas.height = 360;
    demoRoad(context, canvas.width, canvas.height);
    original = context.getImageData(0, 0, canvas.width, canvas.height);
    render();
  }

  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    const request = ++revision;
    try {
      if (file.size > 8000000) throw new Error('Choose an image up to 8 MB.');
      const bitmap = await createImageBitmap(file);
      try {
        if (request !== revision) return;
        const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        original = context.getImageData(0, 0, canvas.width, canvas.height);
        render();
      } finally {
        bitmap.close();
      }
    } catch (error) {
      if (request === revision) status.textContent = error.message;
    }
  });
  for (const control of [threshold, area, overlay]) control.addEventListener('input', render);
  root.querySelector('#road-demo').addEventListener('click', useSample);
  useSample();
  return () => { revision++; };
}

const speechSamples = {
  'en-IN': 'Hello. I can read your text out loud and animate this fictional character.',
  'hi-IN': 'नमस्ते! मैं आपके लिखे हुए वाक्य को बोल सकता हूँ।',
};

export function mountAvatar(root) {
  root.insertAdjacentHTML('beforeend', `
    <div class="columns">
      <section class="panel">
        <h2>Script</h2>
        <label>Language<select id="language"><option value="en-IN">English</option><option value="hi-IN">Hindi</option></select></label>
        <p><label>Text<textarea id="script" maxlength="500"></textarea></label></p>
        <div class="actions"><button id="speak" type="button">Speak</button>
          <button id="stop" type="button" class="secondary" disabled>Stop</button>
          <button id="example" type="button" class="secondary">Load sample</button></div>
        <p class="note status" id="speech-status" role="status"></p>
      </section>
      <section class="panel avatar-stage" aria-label="Avatar preview">
        <canvas width="240" height="240" role="img" aria-label="Illustrated fictional talking avatar" id="avatar"></canvas>
        <p id="caption">Ready</p>
      </section>
    </div>`);
  const canvas = root.querySelector('#avatar');
  const ctx = canvas.getContext('2d');
  const text = root.querySelector('#script');
  const language = root.querySelector('#language');
  const status = root.querySelector('#speech-status');
  const caption = root.querySelector('#caption');
  const play = root.querySelector('#speak');
  const stopButton = root.querySelector('#stop');
  const voice = window.speechSynthesis;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame, timer, active = false, speaking = false, generation = 0;

  function circle(x, y, rx, ry, color) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function draw(time = 0) {
    const movement = speaking && !reduced ? Math.abs(Math.sin(time / 82)) : 0;
    ctx.clearRect(0, 0, 240, 240);
    circle(120, 126, 105, 105, '#437367');
    circle(120, 213, 83, 26, '#abc8bb');
    circle(120, 105, 67, 67, '#14392f');
    circle(120, 122, 60, 62, '#f2c79b');
    circle(58, 120, 11, 14, '#e9b586');
    circle(182, 120, 11, 14, '#e9b586');
    circle(120, 78, 63, 27, '#14392f');
    circle(95, 115, 5, 7, '#172323');
    circle(145, 115, 5, 7, '#172323');
    circle(120, 148, 15, 3 + 13 * movement, '#6b322e');
    if (active && !reduced) frame = requestAnimationFrame(draw);
  }

  function reset(message = '') {
    generation++;
    if (active) voice?.cancel();
    active = false;
    speaking = false;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    stopButton.disabled = true;
    play.disabled = false;
    caption.textContent = 'Ready';
    status.textContent = message;
    draw();
  }

  function speak() {
    const value = text.value.trim();
    if (!value) { status.textContent = 'Enter a line to speak.'; return; }
    const current = ++generation;
    active = true;
    play.disabled = true;
    stopButton.disabled = false;
    caption.textContent = value;
    const base = language.value.slice(0, 2).toLowerCase();
    const voices = voice?.getVoices().filter(item => item.localService) ?? [];
    const selected = voices.find(item => item.lang.toLowerCase() === language.value.toLowerCase())
      ?? voices.find(item => item.lang.toLowerCase().startsWith(base));

    function animateSilently() {
      clearTimeout(timer);
      speaking = true;
      status.textContent = 'Playing a silent preview. A local voice is unavailable.';
      const duration = Math.min(30000, Math.max(1800, value.length * 80));
      timer = setTimeout(() => {
        if (current === generation) reset('Silent preview finished.');
      }, duration);
    }

    draw();
    if (!selected || !window.SpeechSynthesisUtterance) {
      animateSilently();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(value);
    utterance.lang = language.value;
    utterance.voice = selected;
    status.textContent = 'Preparing speech…';
    utterance.onstart = () => {
      if (current !== generation) return;
      speaking = true;
      status.textContent = 'Speaking';
    };
    utterance.onend = () => { if (current === generation) reset('Finished'); };
    utterance.onerror = () => { if (current === generation) animateSilently(); };
    timer = setTimeout(() => { if (current === generation) reset('Speech playback timed out.'); }, 90000);
    try {
      voice.speak(utterance);
    } catch {
      animateSilently();
    }
  }

  function loadSample() { text.value = speechSamples[language.value]; }
  root.querySelector('#example').addEventListener('click', loadSample);
  play.addEventListener('click', speak);
  stopButton.addEventListener('click', () => reset('Stopped'));
  loadSample();
  draw();
  return reset;
}
