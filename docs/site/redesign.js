(() => {
  'use strict';
  document.documentElement.classList.add('js');
  const de = document.documentElement.lang === 'de';
  const tr = (en, ger) => de ? ger : en;
  const themeButton = document.querySelector('.theme-toggle');
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  const storageKey = 'songsta-site-theme';
  const savedTheme = () => { try { return localStorage.getItem(storageKey); } catch { return null; } };
  const applyTheme = theme => {
    document.documentElement.dataset.theme = theme;
    themeButton.setAttribute('aria-pressed', String(theme === 'dark'));
    const label = theme === 'dark' ? tr('Switch to light mode','Zum hellen Modus wechseln') : tr('Switch to dark mode','Zum Dark Mode wechseln');
    themeButton.setAttribute('aria-label', label); themeButton.title = label;
  };
  applyTheme(savedTheme() || (systemTheme.matches ? 'dark' : 'light'));
  themeButton.addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(storageKey, theme); } catch {} applyTheme(theme);
  });
  systemTheme.addEventListener('change', e => { if (!savedTheme()) applyTheme(e.matches ? 'dark' : 'light'); });
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const reveal = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add('is-visible'); reveal.unobserve(entry.target); }
    }), {threshold: .08});
    document.querySelectorAll('.section-head,.showcase,.mini,.visual-card,.room-demo,.sync-grid,.download-grid,.privacy,.faq-list').forEach(el => {
      if (el.getBoundingClientRect().top > innerHeight + 40) { el.classList.add('reveal-ready'); reveal.observe(el); }
    });
    const waves = new IntersectionObserver(entries => entries.forEach(e => e.target.classList.toggle('in-view', e.isIntersecting)));
    document.querySelectorAll('.wave').forEach(el => waves.observe(el));
  }
  document.querySelectorAll('.shot img').forEach(img => {
    const shot = img.closest('.shot');
    const fallback = document.createElement('span'); fallback.className='image-fallback'; fallback.textContent=tr('Screenshot unavailable — '+img.alt,'Screenshot nicht verfügbar — '+img.alt); shot.append(fallback);
    const failed = () => shot.classList.add('image-unavailable');
    img.addEventListener('error', failed); img.addEventListener('load', () => shot.classList.remove('image-unavailable'));
    if (img.complete && !img.naturalWidth) failed();
  });
  const $ = id => document.getElementById(id);
  const menu = document.querySelector('.menu');
  const nav = $('navlinks');
  const closeMenu = () => { menu.setAttribute('aria-expanded', 'false'); nav.classList.remove('open'); };
  menu.addEventListener('click', () => { const open = menu.getAttribute('aria-expanded') !== 'true'; menu.setAttribute('aria-expanded', String(open)); nav.classList.toggle('open', open); });
  nav.addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });
  document.addEventListener('keydown', e => { if(e.key === 'Escape' && nav.classList.contains('open')) { closeMenu(); menu.focus(); } });
  const rooms={
    move: [tr('Move the current song from your computer to a compatible living-room speaker.','Wechsle mit dem aktuellen Song vom Computer auf einen kompatiblen Wohnzimmerlautsprecher.'),false,tr('Idle','Inaktiv')],
    group: [tr('Both compatible speakers play the same song. Each has its own volume; timing may need adjustment.','Beide kompatiblen Lautsprecher spielen denselben Song. Jeder hat seine eigene Lautstärke; das Timing lässt sich anpassen.'),true,'♫ Night Ferry'],
    separate:[tr('The living room plays Night Ferry while the kitchen plays Slow Bridges, with independent queues.','Im Wohnzimmer läuft Night Ferry, in der Küche Slow Bridges – mit eigenen Warteschlangen.'),true,'♫ Slow Bridges']
  };
  document.querySelectorAll('[data-room]').forEach(btn=>btn.addEventListener('click',()=>{
    const mode=btn.dataset.room, item=rooms[mode]; if(!item)return;
    document.querySelectorAll('[data-room]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
    $('room-note').textContent=item[0]; $('kitchen').classList.toggle('active',item[1]); $('kitchen-song').textContent=item[2];
  }));
  const dialog=$('lightbox'); let lastTrigger=null;
  document.querySelectorAll('[data-zoom]').forEach(btn=>btn.addEventListener('click',()=>{
    const image=btn.querySelector('img'); if(!image || !image.naturalWidth)return;
    if(typeof dialog.showModal!=='function'){window.open(image.currentSrc||image.src,'_blank','noopener');return;}
    lastTrigger=btn; const full=dialog.querySelector('img'); full.src=image.currentSrc||image.src; full.alt=image.alt; dialog.showModal();
  }));
  dialog.querySelector('.close').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  dialog.addEventListener('close',()=>{dialog.querySelector('img').removeAttribute('src');lastTrigger?.focus();});
})();
