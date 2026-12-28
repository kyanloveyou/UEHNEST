(function () {
    var toc = document.getElementById('toc'), wide = matchMedia('(min-width: 960px)');
    function sync() { toc.open = wide.matches; }
    wide.addEventListener('change', sync);
    sync();
    var links = [].slice.call(toc.querySelectorAll('a'));
    var heads = links.map(function (a) { return document.querySelector(a.getAttribute('href')); });
    links.forEach(function (a) { a.addEventListener('click', function () { if (!wide.matches) toc.open = false; }); });
    function mark() {
        var now = -1;
        heads.forEach(function (h, i) { if (h.getBoundingClientRect().top < 140) now = i; });
        if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) now = heads.length - 1;
        links.forEach(function (a, i) { if (i === now) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    }
    addEventListener('scroll', mark, { passive: true });
    mark();
})();
