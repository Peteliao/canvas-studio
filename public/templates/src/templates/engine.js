/*
 * 海报模板引擎 —— 所有 templates/*.html 共用
 * 页面在 window.POSTER_CONFIG 里写配置，本脚本把内容填进带 data-slot 的占位元素。
 * 支持的字段：
 *   title            页面标题
 *   image            主图路径（相对模板 HTML 所在目录）
 *   imagePosition    可选：主图裁切位置，如 '50% 42%'
 *   brand / category / overline / productName / productSub / seal / campaignHeadline
 *   campaignHeadline 可为字符串，也可为数组（每项一行）
 *   campaignLabel / sideNote / sideLeft / sideRight
 *   qrLabel / qrCaption / qrMark
 *   headline         标题行数组；每行可以是字符串，也可以是分段数组 [{t:'文字', hl:true}]
 *   keyPoints        要点短语数组（仅 06 使用）
 *   benefits         [{hook:'主卖点', support:'补充说明'}]，最多 3 条
 *   theme            覆盖 CSS 变量：paper / ink / muted / line / accent / accentDeep（自动转 --accent-deep）
 *                    以及模板私有变量（如 block / on-block / slab / bg-hi / h1-size 等）
 *
 * 整体配色：URL 加 &palette=配色id，engine 会从 configs/palettes.js 的 POSTER_PALETTES[data-tpl] 中
 * 找到对应配色，用它的 theme 覆盖 config 的 theme（config 里的 h1-size 等内容型变量保留）。
 */
(function () {
  var cfg = window.POSTER_CONFIG || {};
  var root = document.documentElement;

  /* 整体配色：?palette=配色id，从 configs/palettes.js 里按模板取色，覆盖 config 里的 theme */
  var pal = null;
  try {
    var pid = new URLSearchParams(location.search).get('palette');
    var tpl = document.body ? document.body.getAttribute('data-tpl') : null;
    var list = (window.POSTER_PALETTES && tpl && window.POSTER_PALETTES[tpl]) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === pid && list[i].theme) { pal = list[i]; break; }
    }
  } catch (e) { /* 忽略非法参数 */ }

  var theme = {};
  if (cfg.theme) Object.keys(cfg.theme).forEach(function (k) { theme[k] = cfg.theme[k]; });
  if (pal) Object.keys(pal.theme).forEach(function (k) { theme[k] = pal.theme[k]; });
  Object.keys(theme).forEach(function (k) {
    /* 兼容驼峰写法：accentDeep → --accent-deep */
    var cssKey = k.replace(/[A-Z]/g, function (m) { return '-' + m.toLowerCase(); });
    root.style.setProperty('--' + cssKey, theme[k]);
  });
  if (pal) root.setAttribute('data-palette', pal.id);

  function setAll(slot, val) {
    if (val == null) return;
    document.querySelectorAll('[data-slot="' + slot + '"]').forEach(function (el) {
      el.textContent = val;
    });
  }

  ['brand', 'category', 'overline', 'productName', 'productSub', 'campaignLabel', 'sideNote', 'sideLeft', 'sideRight', 'seal', 'qrLabel', 'qrCaption', 'qrMark']
    .forEach(function (k) { setAll(k, cfg[k]); });

  /* 金句：支持字符串，也支持数组（每项一行） */
  document.querySelectorAll('[data-slot="campaignHeadline"]').forEach(function (el) {
    if (cfg.campaignHeadline == null) return;
    if (Array.isArray(cfg.campaignHeadline)) {
      el.innerHTML = '';
      cfg.campaignHeadline.forEach(function (line, i) {
        if (i) el.appendChild(document.createElement('br'));
        el.appendChild(document.createTextNode(line));
      });
    } else {
      el.textContent = cfg.campaignHeadline;
    }
  });

  var h = document.querySelector('[data-slot="headline"]');
  if (h && cfg.headline) {
    h.innerHTML = '';
    cfg.headline.forEach(function (line, i) {
      if (i) h.appendChild(document.createElement('br'));
      var segs = Array.isArray(line) ? line : [{ t: line }];
      segs.forEach(function (seg) {
        var s = typeof seg === 'string' ? { t: seg } : seg;
        if (s.hl) {
          var em = document.createElement('em');
          em.textContent = s.t;
          h.appendChild(em);
        } else {
          h.appendChild(document.createTextNode(s.t));
        }
      });
    });
  }

  var wrap = document.querySelector('[data-slot="benefits"]');
  if (wrap && cfg.benefits) {
    wrap.innerHTML = '';
    cfg.benefits.forEach(function (b, i) {
      var item = document.createElement('div');
      item.className = 'benefit';
      var num = document.createElement('span');
      num.className = 'num';
      num.textContent = ('0' + (i + 1)).slice(-2);
      var hook = document.createElement('span');
      hook.className = 'hook';
      hook.textContent = b.hook;
      var sup = document.createElement('span');
      sup.className = 'sup';
      sup.textContent = b.support || '';
      item.appendChild(num);
      item.appendChild(hook);
      item.appendChild(sup);
      wrap.appendChild(item);
    });
  }

  var kp = document.querySelector('[data-slot="keypoints"]');
  if (kp && cfg.keyPoints) {
    kp.innerHTML = '';
    cfg.keyPoints.forEach(function (t, i) {
      var row = document.createElement('div');
      row.className = 'kp';
      var n = document.createElement('span');
      n.className = 'kpn';
      n.textContent = ('0' + (i + 1)).slice(-2);
      var x = document.createElement('span');
      x.className = 'kpt';
      x.textContent = t;
      row.appendChild(n);
      row.appendChild(x);
      kp.appendChild(row);
    });
  }

  document.querySelectorAll('[data-slot="image"]').forEach(function (img) {
    if (cfg.image) {
      img.src = cfg.image;
      img.alt = cfg.productName || '';
      if (cfg.imagePosition) img.style.objectPosition = cfg.imagePosition;
    }
  });
  if (cfg.title) document.title = cfg.title;
})();
