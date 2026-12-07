window.__ModuleLoader__.load({
  id: 'dsh-echarts-stats',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const LIBRARY_URL = 'http://127.0.0.1:7788/';

    /* 跟随 dsh 的深浅色：优先 data-theme，其次 .dark，最后按 body 背景亮度判断 */
    function hostTheme() {
      try {
        const themed = document.querySelector('[data-theme]');
        if (themed && themed.getAttribute('data-theme') === 'dark') return 'dark';
        if (document.documentElement.classList.contains('dark') || document.body.classList.contains('dark')) return 'dark';
        const bg = getComputedStyle(document.body).backgroundColor;
        const m = bg && bg.match(/\d+/g);
        if (m && m.length >= 3) {
          const [r, g, b] = m.map(Number);
          if ((r * 299 + g * 587 + b * 114) / 1000 < 128) return 'dark';
        }
      } catch (e) { /* ignore */ }
      return 'light';
    }

    function ChartIcon() {
      return h('svg', {
        width: 18, height: 18, viewBox: '0 0 18 18', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true'
      },
        h('path', { d: 'M2.5 15.5h13' }),
        h('path', { d: 'M4.5 15V9.5' }),
        h('path', { d: 'M9 15V4.5' }),
        h('path', { d: 'M13.5 15v-7' })
      );
    }

    function ReportPanel() {
      const [theme, setTheme] = React.useState(() => hostTheme());

      React.useEffect(() => {
        const el = document.documentElement;
        const mo = new MutationObserver(() => setTheme(hostTheme()));
        mo.observe(el, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
        if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
        const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
        const onMq = () => setTheme(hostTheme());
        if (mq && mq.addEventListener) mq.addEventListener('change', onMq);
        const t = setInterval(() => setTheme(hostTheme()), 3000);
        return () => {
          mo.disconnect();
          if (mq && mq.removeEventListener) mq.removeEventListener('change', onMq);
          clearInterval(t);
        };
      }, []);

      const src = LIBRARY_URL + '?theme=' + theme;

      return h('div', {
        style: {
          display: 'flex', flexDirection: 'column',
          height: 'calc(100vh - 56px)', minHeight: 420,
          padding: '8px 12px 12px', boxSizing: 'border-box'
        }
      },
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '4px 4px 8px', fontSize: 13, color: 'var(--dsw-alias-text-secondary, #6b7280)'
          }
        },
          h('strong', { style: { fontSize: 13.5, color: 'var(--dsw-alias-text-primary, #111827)' } }, 'ECharts 报表库'),
          h('code', { style: { fontSize: 12, opacity: 0.75 } }, '127.0.0.1:7788'),
          h('span', { style: { flex: 1 } }),
          h('a', {
            href: LIBRARY_URL, target: '_blank', rel: 'noreferrer',
            style: { fontSize: 12.5, color: '#4c6ef5', textDecoration: 'none' }
          }, '新窗口打开 ↗')
        ),
        h('iframe', {
          src,
          title: 'ECharts 报表库',
          style: {
            flex: 1, width: '100%', border: '1px solid var(--dsw-alias-border-secondary, #e5e7eb)',
            borderRadius: 12, background: theme === 'dark' ? '#0f1116' : '#fff'
          }
        })
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: 'echarts-stats', order: 15, label: '报表库'
        }, ChartIcon));
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: 'echarts-stats'
        }, ReportPanel));
      }
    };
  }
});
