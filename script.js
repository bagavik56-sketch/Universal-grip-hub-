(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('.section-heading,.feature,.steps article,.use-card,.download-card,.faq').forEach(el => el.classList.add('reveal'));

  const menuButton = document.getElementById('menu-button');
  const nav = document.getElementById('nav');
  menuButton?.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menuButton.setAttribute('aria-expanded', String(open));
  });
  nav?.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
    nav.classList.remove('open');
    menuButton?.setAttribute('aria-expanded', 'false');
  }));

  const revealItems = document.querySelectorAll('.reveal');
  if (reduced || !('IntersectionObserver' in window)) {
    revealItems.forEach(el => el.classList.add('in'));
  } else {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) { entry.target.classList.add('in'); observer.unobserve(entry.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -30px' });
    revealItems.forEach(el => observer.observe(el));
  }

  const sections = document.querySelectorAll('main section[id]');
  const links = document.querySelectorAll('.nav a[href^="#"]');
  if ('IntersectionObserver' in window) {
    const sectionObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        links.forEach(link => link.classList.toggle('active', link.getAttribute('href') === '#' + entry.target.id));
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(section => sectionObserver.observe(section));
  }

  let hardwareLabel = 'Kreo Harpy · 30FA:1440 · Wired';

  document.querySelectorAll('.mock-node').forEach(node => {
    node.addEventListener('click', () => {
      document.querySelectorAll('.mock-node').forEach(n => n.classList.toggle('selected', n === node));
      const id = node.dataset.node || node.textContent.trim();
      const name = node.dataset.name || 'Button';
      const selected = document.getElementById('mock-selected');
      if (selected) selected.textContent = id + ' / ' + name;
      const event = document.getElementById('mock-event');
      if (event) event.textContent = `› ${id} pressed · ${name}`;
    });
  });

  document.querySelectorAll('.palette-item').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.palette-item').forEach(i => i.classList.toggle('active', i === item));
      const value = item.dataset.assign || item.textContent.trim();
      const assignment = document.getElementById('mock-assignment');
      if (assignment) assignment.textContent = value;
      const event = document.getElementById('mock-event');
      if (event) event.textContent = `› assigned: ${value}`;
    });
  });

  const hardwareData = {
    harpy: { label: 'Kreo Harpy · 30FA:1440 · Wired', device: 'Kreo Harpy', buttons: '6 of 6', map: ['G1 Left','G2 Right','G3 Middle','G4 Back','G5 Forward','G6 DPI'] },
    universal: { label: 'Universal HID · 3 buttons detected', device: 'Universal HID', buttons: '3 of 3', map: ['G1 Left','G2 Right','G3 Middle'] }
  };
  document.querySelectorAll('.hw-card').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.hw-card').forEach(c => c.classList.toggle('active', c === card));
      const data = hardwareData[card.dataset.hw] || hardwareData.harpy;
      hardwareLabel = data.label;
      const subtitle = document.getElementById('mock-subtitle');
      const device = document.getElementById('mock-device');
      const buttons = document.getElementById('mock-buttons');
      const map = document.getElementById('hw-map');
      if (subtitle) subtitle.textContent = data.label;
      if (device) device.textContent = data.device;
      if (buttons) buttons.textContent = data.buttons;
      if (map) map.innerHTML = data.map.map(m => `<span>${m}</span>`).join('');
      const event = document.getElementById('mock-event');
      if (event) event.textContent = `› detected: ${data.buttons} buttons`;
    });
  });

  const mockRun = document.getElementById('mock-run');
  mockRun?.addEventListener('click', () => {
    const output = document.getElementById('mock-output');
    if (output) output.innerHTML = '› loaded script.lua · 6 buttons detected<br>› OnEvent armed · arg 4 / 5<br>› script running · 0 errors';
  });

  const titles = { assign: ['Button assignments', 'Counter-Strike 2 · Default layer'], script: ['Lua scripting', 'script.lua · 6 buttons detected'], hardware: ['Detected hardware', hardwareLabel] };
  document.querySelectorAll('.mock-switch button').forEach(button => {
    button.addEventListener('click', () => {
      const key = button.dataset.mock;
      document.querySelectorAll('.mock-switch button').forEach(b => b.classList.toggle('active', b === button));
      document.querySelectorAll('.mock-panel').forEach(panel => panel.classList.toggle('active', panel.dataset.panel === key));
      const [title, subtitle] = titles[key] || [];
      const t = document.getElementById('mock-title'), s = document.getElementById('mock-subtitle');
      if (t) t.textContent = title;
      if (s) s.textContent = subtitle || hardwareLabel;
    });
  });

  const sequence = document.querySelector('.sequence');
  if (sequence) {
    const canvas = document.getElementById('sequence-canvas');
    const ctx = canvas && canvas.getContext('2d', { alpha: false });
    const bar = document.getElementById('sequence-bar');
    const counter = document.getElementById('sequence-count');
    const title = document.getElementById('sequence-title');
    const caption = document.getElementById('sequence-caption');
    const total = 94;
    const frames = Array.from({ length: total }, (_, i) => {
      const img = new Image();
      img.src = `./frames/${String(i + 1).padStart(3, '0')}.jpg`;
      return img;
    });
    const phases = [
      { at: 0, title: 'Every layer,<br>under your control.', text: 'From shell to sensor to signal — UGH gives every part of your mouse a job.' },
      { at: 0.36, title: 'Read the hardware.', text: 'Name, connection, button count. The board is built from what is actually plugged in.' },
      { at: 0.72, title: 'Wire the control.', text: 'Lua scripts, macros, G-Shift layers and DPI steps live on the buttons you really have.' }
    ];
    let current = -1, drawn = -1, ticking = false;

    const draw = index => {
      if (!ctx || index < 0 || drawn === index) return;
      const img = frames[index];
      if (!img.complete || !img.naturalWidth) return;
      const cw = canvas.width, ch = canvas.height;
      const scale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
      drawn = index;
    };

    const resize = () => {
      if (!canvas || !ctx) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round((canvas.clientWidth || innerWidth) * dpr);
      canvas.height = Math.round((canvas.clientHeight || innerHeight) * dpr);
      drawn = -1;
      draw(current);
    };

    frames.forEach((img, i) => img.addEventListener('load', () => { if (i === current) draw(i); }));

    const update = () => {
      ticking = false;
      const rect = sequence.getBoundingClientRect();
      const travel = Math.max(1, sequence.offsetHeight - innerHeight);
      const progress = Math.max(0, Math.min(1, -rect.top / travel));
      const index = Math.min(total - 1, Math.floor(progress * (total - 1)));
      if (index !== current) {
        current = index;
        draw(index);
        if (counter) counter.textContent = String(index + 1).padStart(2, '0') + ' / ' + total;
      }
      if (bar) bar.style.width = (progress * 100).toFixed(1) + '%';
      for (const phase of phases) {
        if (progress < phase.at) continue;
        if (title && title.dataset.phase !== String(phase.at)) {
          title.innerHTML = phase.title;
          if (caption) caption.textContent = phase.text;
          title.dataset.phase = String(phase.at);
        }
      }
    };
    if (reduced) {
      current = Math.floor(total / 2);
      resize();
      draw(current);
      if (counter) counter.textContent = String(current + 1).padStart(2, '0') + ' / ' + total;
      if (bar) bar.style.width = '50%';
    } else {
      resize();
      window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
      window.addEventListener('resize', () => { resize(); update(); });
      update();
    }
  }

  document.querySelectorAll('.faq details').forEach(panel => {
    panel.addEventListener('toggle', () => {
      if (panel.open) document.querySelectorAll('.faq details').forEach(other => { if (other !== panel) other.open = false; });
    });
  });
})();
