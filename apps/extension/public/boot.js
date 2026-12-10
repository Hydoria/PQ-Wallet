// 页面渲染前同步设置主题与语言属性，避免先亮后暗的闪烁。只读本扩展自己的 localStorage。
(function () {
  try {
    var t = localStorage.getItem('pqw.theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    var l = localStorage.getItem('pqw.lang');
    if (l !== 'zh' && l !== 'en') l = (navigator.language || '').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en';
    document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en';
  } catch (e) {
    /* 读不到就跟随系统 */
  }
})();
